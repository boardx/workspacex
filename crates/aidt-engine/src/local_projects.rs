//! Desktop-only project metadata. A group is still a regular workshop, so
//! steps, reports, uploads and cloud hydration keep their existing IDs.
use crate::{json_err, persist_workshop, store::CoverChange, AppState, Store};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::Response,
    routing::{get, patch, post},
    Json, Router,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    path::PathBuf,
    sync::Arc,
};
use uuid::Uuid;

mod roles;
use roles::Roles;

type Result<T> = std::result::Result<T, Response>;
type ApiResult = Result<Json<Value>>;

pub fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/local-projects", get(list).post(create))
        .route("/api/local-projects/:project", patch(edit).delete(remove))
        .route("/api/local-projects/:project/groups", post(create_group))
        .route(
            "/api/local-projects/:project/groups/:group",
            patch(edit_group).delete(remove_group),
        )
        .route(
            "/api/local-projects/:project/groups/:group/join",
            post(join_group),
        )
}

fn invalid(message: impl Into<String>) -> Response {
    json_err(StatusCode::BAD_REQUEST, message)
}

fn storage(error: impl std::fmt::Display) -> Response {
    json_err(
        StatusCode::INTERNAL_SERVER_ERROR,
        format!("本地项目读写失败：{error}"),
    )
}

// The leading dot keeps metadata outside the namespace of old workshop
// asset directories. The old flat *.json scanner never sees these files.
fn directory(store: &Store) -> PathBuf {
    store.data_dir.join(".local-projects")
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn project_id(ws: &Value) -> String {
    match ws["localProjectId"].as_str() {
        Some(id) => id.to_owned(),
        None => format!("legacy-{}", ws["id"].as_str().unwrap_or_default()),
    }
}

// A local partition, not cloud authorization. Only omission selects the
// device-only directory. Reject ambiguous queries and invalid saved scopes.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProjectScope {
    #[serde(default, deserialize_with = "org_id")]
    org_id: Option<String>,
}

fn org_id<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Option<String>, D::Error> {
    let id = String::deserialize(deserializer)?;
    if !valid_id(&id) {
        return Err(serde::de::Error::custom("组织编号无效"));
    }
    Ok(Some(id))
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Project {
    id: String,
    #[serde(
        default,
        deserialize_with = "org_id",
        skip_serializing_if = "Option::is_none"
    )]
    org_id: Option<String>,
    title: String,
    members: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    roles: Option<Roles>,
    // Keep the original on-disk format for single courses. Never reinterpret
    // pre-existing free-form tags as course names.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    course_tag: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    course_tags: Vec<String>,
    tags: Vec<String>,
    cover_url: String,
    updated_at: String,
}

// One of the 20 Web project tag slots is reserved for the AIDT profile.
const MAX_PROJECT_LABELS: usize = 19;

impl Project {
    fn new(id: String, org_id: Option<String>) -> Self {
        Self {
            id,
            org_id,
            title: String::new(),
            members: Vec::new(),
            roles: None,
            course_tag: String::new(),
            course_tags: Vec::new(),
            tags: Vec::new(),
            cover_url: String::new(),
            updated_at: String::new(),
        }
    }

    fn update_courses(&mut self, body: &Value) -> Result<()> {
        let values = match (body.get("courseTag"), body.get("courseTags")) {
            (None, None) => return Ok(()),
            (Some(_), Some(_)) => return Err(invalid("请只提交一份课程标签")),
            (Some(value), None) => {
                // A legacy editor does not know about additional courses.
                if !self.course_tags.is_empty() {
                    return Err(json_err(
                        StatusCode::CONFLICT,
                        "项目有多个课程标签，请升级客户端后重试",
                    ));
                }
                std::slice::from_ref(value)
            }
            (None, Some(value)) => value
                .as_array()
                .ok_or_else(|| invalid("课程标签格式无效"))?
                .as_slice(),
        };
        if values.len() > MAX_PROJECT_LABELS {
            return Err(invalid("最多添加 19 个课程标签"));
        }
        let mut courses = Vec::new();
        for value in values {
            let label = value
                .as_str()
                .ok_or_else(|| invalid("课程标签格式无效"))?
                .trim();
            if label.is_empty() {
                if body.get("courseTag").is_some() {
                    continue; // Legacy explicit clear.
                }
                return Err(invalid("课程标签不能为空"));
            }
            // AidtCourseTag uses 40 UTF-16 units including the reserved “课程：” prefix.
            if label.encode_utf16().count() > 37 || label.chars().any(char::is_control) {
                return Err(invalid("课程标签最多 37 个字符，不能包含控制字符"));
            }
            if !courses.iter().any(|existing| existing == label) {
                courses.push(label.to_owned());
            }
        }
        self.course_tag = if courses.len() == 1 {
            courses.remove(0)
        } else {
            String::new()
        };
        self.course_tags = courses;
        Ok(())
    }

    fn check_roster(&self, roster: &[String]) -> std::result::Result<(), String> {
        if let Some(unknown) = roster.iter().find(|name| !self.members.contains(name)) {
            return Err(format!("请先把「{unknown}」添加到项目成员"));
        }
        Ok(())
    }

    // Existing workshops may share a participant. Keep those assignments until
    // explicitly removed, but prevent new overlaps as in the web group editor.
    fn check_assignment(
        &self,
        groups: &[Value],
        id: &str,
        roster: &[String],
    ) -> std::result::Result<(), String> {
        let current = groups.iter().find(|g| g["id"] == id);
        for name in roster {
            let assigned = |g: &Value| {
                g["memberNames"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|n| n == name))
            };
            if !current.is_some_and(assigned)
                && groups
                    .iter()
                    .any(|g| g["localProjectId"] == self.id && assigned(g))
            {
                return Err(format!("「{name}」已加入其他小组，请刷新名单后重试"));
            }
        }
        Ok(())
    }

    fn path(&self, store: &Store) -> PathBuf {
        directory(store).join(format!("{}.json", self.id))
    }

    fn write(&self, store: &Store) -> Result<()> {
        let dir = directory(store);
        fs::create_dir_all(&dir).map_err(storage)?;
        let tmp = dir.join(format!("{}.tmp", Uuid::new_v4()));
        let serialized = serde_json::to_vec(self).map_err(storage)?;
        fs::write(&tmp, serialized)
            .and_then(|_| fs::rename(&tmp, self.path(store)))
            .map_err(|err| {
                let _ = fs::remove_file(&tmp);
                storage(err)
            })
    }

    fn save(&mut self, store: &Store, raw: Option<&str>) -> Result<()> {
        // A virtual legacy project's cover still belongs to its first group.
        // Copy it once, before editing or deleting that group.
        let mut change = cover(store, &self.id, raw)?;
        if raw.is_none()
            && !self.cover_url.is_empty()
            && !self.path(store).try_exists().map_err(storage)?
        {
            if let Some((src, _)) = self
                .id
                .strip_prefix("legacy-")
                .and_then(|id| store.find_cover(id))
            {
                let bytes = fs::read(&src).map_err(storage)?;
                let ext = src
                    .extension()
                    .and_then(|v| v.to_str())
                    .ok_or_else(|| storage("封面格式无效"))?;
                change = Some(
                    store
                        .replace_cover(&self.id, Some((ext, &bytes)))
                        .map_err(storage)?,
                );
            } else {
                self.cover_url.clear();
            }
        }
        if let Some(update) = &change {
            self.cover_url = cover_url(&self.id, &update.version);
        }
        self.write(store)?;
        if let Some(update) = change {
            update.commit();
        }
        Ok(())
    }

    fn materialize(&mut self, store: &Store) -> Result<()> {
        if !self.path(store).try_exists().map_err(storage)? {
            self.save(store, None)?;
        }
        Ok(())
    }
}

fn bound_project(store: &Store, ws: &Value) -> std::result::Result<Option<Project>, String> {
    let id = project_id(ws);
    if !valid_id(&id) {
        return Ok(None);
    }
    let bytes = match fs::read(directory(store).join(format!("{id}.json"))) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let project: Project = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    if project.id != id {
        return Err("项目编号无效".to_string());
    }
    Ok(Some(project))
}

/// Read the current project title when generating a report or opening a
/// group. Renaming a project never rewrites historical reports or large media.
pub(crate) fn apply_project_title(store: &Store, ws: &mut Value) {
    if let Ok(Some(project)) = bound_project(store, ws) {
        ws["title"] = json!(project.title);
    }
}

// Legacy PATCH and cloud replay must not bypass a saved project's roster.
pub(crate) fn validate_bound_members(
    store: &Store,
    ws: &Value,
    raw: &str,
) -> std::result::Result<(), String> {
    if let Some(project) = bound_project(store, ws)? {
        let roster = names(ws, raw);
        project.check_roster(&roster)?;
        let catalog = Catalog::read(store, project.org_id.clone())
            .map_err(|_| "无法读取项目小组".to_string())?;
        // Hydration has already applied the incoming names to ws. Compare the
        // on-disk group, not the proposed document, before allowing a replay.
        if project.roles.is_some()
            && !catalog.groups.iter().any(|g| {
                g["id"] == ws["id"]
                    && g["localProjectId"] == project.id
                    && g["memberNames"] == json!(roster)
            })
        {
            return Err("请在「项目成员」中分配组员".to_string());
        }
        project.check_assignment(
            &catalog.groups,
            ws["id"].as_str().unwrap_or_default(),
            &roster,
        )?;
    }
    Ok(())
}

pub(crate) fn check_legacy_delete(store: &Store, id: &str) -> Result<()> {
    if let Some(ws) = store.load_workshop(id) {
        if bound_project(store, &ws)
            .map_err(storage)?
            .is_some_and(|p| p.roles.is_some())
        {
            return Err(json_err(
                StatusCode::FORBIDDEN,
                "请在「项目小组」中删除小组",
            ));
        }
    }
    Ok(())
}

pub(crate) fn normalize_tags(tags: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        if let Some(s) = t.as_str() {
            // Same UTF-16 limits as AidtGroupDetails in @repo/contracts/aidt-groups.
            let mut units = 0;
            let clean: String = s
                .trim()
                .trim_start_matches('#')
                .trim()
                .chars()
                .take_while(|ch| {
                    units += ch.len_utf16();
                    units <= 32
                })
                .collect();
            if !clean.is_empty() && !out.iter().any(|x| x == &clean) {
                out.push(clean);
            }
        }
        if out.len() >= 10 {
            break;
        }
    }
    out
}

const SEPARATORS: &[char] = &[',', '，', '、', ';', '；', '\n', '\r', '\t'];

fn names(ws: &Value, raw: &str) -> Vec<String> {
    // Only the pre-project form advertised spaces as separators. Preserve
    // Western full names and new explicitly selected names intact.
    let legacy_chinese = ws.get("localProjectId").is_none()
        && raw.chars().all(|c| {
            matches!(c, '㐀'..='䶿' | '一'..='鿿') || c.is_whitespace() || SEPARATORS.contains(&c)
        });
    let mut members = vec![];
    for name in raw
        .split(|c: char| SEPARATORS.contains(&c) || (legacy_chinese && c.is_whitespace()))
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if !members.iter().any(|n| n == name) {
            members.push(name.to_string());
        }
    }
    members
}

fn members(body: &Value) -> Result<Option<Vec<String>>> {
    let Some(value) = body.get("members") else {
        return Ok(None);
    };
    let mut result = vec![];
    for raw in value.as_array().ok_or_else(|| invalid("请提供成员名单"))? {
        let name = raw.as_str().unwrap_or_default().trim();
        if name.is_empty() || name.contains(SEPARATORS) {
            return Err(invalid("请逐个填写有效的成员姓名"));
        }
        if !result.iter().any(|n| n == name) {
            result.push(name.to_string());
        }
    }
    Ok(Some(result))
}

fn field(body: &Value, key: &str, fallback: &str, error: &str) -> Result<String> {
    let name = body
        .get(key)
        .map(|s| s.as_str().unwrap_or_default())
        .unwrap_or(fallback)
        .trim();
    if name.is_empty() {
        return Err(invalid(error));
    }
    Ok(name.to_string())
}

fn cover_url(id: &str, version: &str) -> String {
    if version.is_empty() {
        String::new()
    } else {
        format!("/api/workshops/{id}/cover?v={version}")
    }
}

fn cover_image(body: &Value) -> Result<Option<&str>> {
    body.get("coverImage")
        .map(|raw| raw.as_str().ok_or_else(|| invalid("封面格式无效")))
        .transpose()
}

fn cover(store: &Store, id: &str, raw: Option<&str>) -> Result<Option<CoverChange>> {
    let Some(data) = raw.map(str::trim) else {
        return Ok(None);
    };
    let image = if data.is_empty() {
        None
    } else {
        if !data.starts_with("data:image/") {
            return Err(invalid("封面必须为图片"));
        }
        Some(Store::decode_cover(data).map_err(invalid)?)
    };
    let bytes = image.as_ref().map(|(ext, bytes)| (*ext, bytes.as_slice()));
    store.replace_cover(id, bytes).map(Some).map_err(storage)
}

pub(crate) fn save_workshop(store: &Store, ws: &mut Value, raw: Option<&str>) -> Result<()> {
    let id = ws["id"].as_str().ok_or_else(|| invalid("小组编号无效"))?;
    let change = cover(store, id, raw)?;
    if let Some(update) = &change {
        ws["coverVersion"] = json!(update.version);
    }
    persist_workshop(store, ws)?;
    if let Some(update) = change {
        update.commit();
    }
    Ok(())
}

struct Catalog {
    org_id: Option<String>,
    has_unscoped: bool,
    projects: BTreeMap<String, Project>,
    missing_parents: HashSet<String>,
    groups: Vec<Value>,
    skipped_count: usize,
    unreadable_groups: usize,
}

impl Catalog {
    fn read(store: &Store, org_id: Option<String>) -> Result<Self> {
        let dir = directory(store);
        let mut projects = BTreeMap::new();
        let mut skipped_count = 0;
        if dir.try_exists().map_err(storage)? {
            for entry in fs::read_dir(dir).map_err(storage)? {
                let path = entry.map_err(storage)?.path();
                if path.extension().and_then(|x| x.to_str()) != Some("json") {
                    continue;
                }
                let parsed = fs::read(&path)
                    .ok()
                    .and_then(|bytes| serde_json::from_slice::<Project>(&bytes).ok());
                let Some(p) = parsed.filter(|p| valid_id(&p.id) && p.path(store) == path) else {
                    skipped_count += 1;
                    continue;
                };
                projects.insert(p.id.clone(), p);
            }
        }
        let (workshops, unreadable_groups) = store.workshop_inventory();
        skipped_count += unreadable_groups;
        let mut groups = Vec::new();
        let mut missing_parents = HashSet::new();
        for mut ws in workshops {
            let id = project_id(&ws);
            // Never fabricate an editable replacement for a corrupt parent.
            // Only old, unbound workshops may project a virtual parent.
            if !valid_id(&id)
                || (!projects.contains_key(&id)
                    && (ws.get("localProjectId").is_some()
                        || directory(store)
                            .join(format!("{id}.json"))
                            .try_exists()
                            .unwrap_or(true)))
            {
                // Reusing this ID for an import would silently adopt the
                // orphaned group's contents into the importing organization.
                missing_parents.insert(id);
                skipped_count += 1;
                continue;
            }
            let roster = names(&ws, ws["members"].as_str().unwrap_or_default());
            let parent = projects.entry(id.clone()).or_insert_with(|| Project {
                id: id.clone(),
                org_id: None,
                title: ws["title"].as_str().unwrap_or_default().to_string(),
                members: roster.clone(),
                roles: None,
                course_tag: String::new(),
                course_tags: Vec::new(),
                tags: ws["tags"]
                    .as_array()
                    .map(|tags| normalize_tags(tags))
                    .unwrap_or_default(),
                cover_url: ws["coverUrl"].as_str().unwrap_or_default().to_string(),
                updated_at: ws["updatedAt"].as_str().unwrap_or_default().to_string(),
            });
            if parent.org_id != org_id {
                continue;
            }
            ws["title"] = json!(parent.title);
            ws["localProjectId"] = json!(id);
            ws["memberNames"] = json!(roster);
            groups.push(ws);
        }
        // Resolve virtual parents before filtering. A saved legacy project
        // in another organization must never reappear as an unassigned one.
        let has_unscoped = org_id.is_some() && projects.values().any(|p| p.org_id.is_none());
        projects.retain(|_, p| p.org_id == org_id);
        Ok(Self {
            org_id,
            has_unscoped,
            projects,
            missing_parents,
            groups,
            skipped_count,
            unreadable_groups,
        })
    }

    fn project(&self, id: &str) -> Result<Project> {
        self.projects
            .get(id)
            .cloned()
            .ok_or_else(|| json_err(StatusCode::NOT_FOUND, "未找到本地项目"))
    }

    fn group(&self, project: &str, id: &str) -> Result<()> {
        if !self
            .groups
            .iter()
            .any(|w| w["id"] == id && w["localProjectId"] == project)
        {
            return Err(json_err(StatusCode::NOT_FOUND, "该项目中未找到这个小组"));
        }
        Ok(())
    }

    fn response(self) -> Value {
        let mut projects = self.projects.into_values().collect::<Vec<_>>();
        projects.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        let mut out = json!({"projects":projects, "workshops":self.groups});
        if let Some(id) = self.org_id {
            out["orgId"] = json!(id);
        }
        if self.has_unscoped {
            out["hasUnscoped"] = json!(true);
        }
        if self.skipped_count > 0 {
            out["skippedCount"] = json!(self.skipped_count);
        }
        out
    }
}

// Serialize reads and mutations for membership checks and project deletion.
// All storage is local and no lock is held across an await.
fn with_catalog(
    state: &AppState,
    org_id: Option<String>,
    action: impl FnOnce(&Store, Catalog) -> ApiResult,
) -> ApiResult {
    let store = &state.store;
    let _guard = store
        .local_projects_lock
        .lock()
        .map_err(|_| storage("项目暂时不可用"))?;
    action(store, Catalog::read(store, org_id)?)
}

fn active_workshop(store: &Store, groups: &[Value]) -> Option<Value> {
    groups
        .first()
        .and_then(|ws| ws["id"].as_str())
        .and_then(|id| store.load_workshop(id))
}

// Desktop sync needs a read-only inventory. Legacy Studio keeps its
// auto-created first workshop unless the caller explicitly opts out.
pub(crate) async fn list_workshops(
    State(state): State<Arc<AppState>>,
    Query(query): Query<HashMap<String, String>>,
) -> Json<Value> {
    let store = &state.store;
    if query
        .get("createDefault")
        .is_some_and(|flag| flag == "false")
    {
        let workshops = store.list_workshops();
        let active = active_workshop(store, &workshops);
        return Json(json!({ "workshops": workshops, "active": active }));
    }
    let active = store.get_or_create_default();
    Json(json!({ "workshops": store.list_workshops(), "active": active }))
}

async fn list(State(state): State<Arc<AppState>>, Query(scope): Query<ProjectScope>) -> ApiResult {
    with_catalog(&state, scope.org_id, |store, catalog| {
        let active = active_workshop(store, &catalog.groups);
        let mut out = catalog.response();
        out["active"] = json!(active);
        Ok(Json(out))
    })
}

async fn create(
    State(state): State<Arc<AppState>>,
    Query(scope): Query<ProjectScope>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult {
    save_project(&state, scope, None, &headers, body)
}

async fn edit(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(scope): Query<ProjectScope>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult {
    if body.get("assignUnscoped").is_some() {
        if scope.org_id.is_none() || body != json!({"assignUnscoped":true}) {
            return Err(invalid("请单独确认将本机项目归入当前组织"));
        }
        // Look up only unassigned records, then persist and reload the target
        // directory under the same lock. Workshop IDs and contents stay intact.
        return with_catalog(&state, None, |store, catalog| {
            let mut project = catalog.project(&id)?;
            if let Some(roles) = &mut project.roles {
                roles.assign_to_org(&headers)?;
            }
            project.org_id = scope.org_id.clone();
            project.updated_at = Utc::now().to_rfc3339();
            project.save(store, None)?;
            project_response(Catalog::read(store, scope.org_id)?, project)
        });
    }
    if body.get("founder").is_some()
        || body.get("roleChange").is_some()
        || body.get("linkMember").is_some()
    {
        return with_catalog(&state, scope.org_id, |store, catalog| {
            let mut project = catalog.project(&id)?;
            project.edit_roles(&headers, &body)?;
            project.updated_at = Utc::now().to_rfc3339();
            project.save(store, None)?;
            project_response(Catalog::read(store, catalog.org_id)?, project)
        });
    }
    if let Some(member) = body.get("removeMember") {
        let name = member.as_str().ok_or_else(|| invalid("请指定项目成员"))?;
        return with_catalog(&state, scope.org_id, |store, catalog| {
            remove_member(store, catalog, &id, name, &headers, &body)
        });
    }
    save_project(&state, scope, Some(id), &headers, body)
}

fn check_previous(body: &Value, roster: &[String]) -> Result<()> {
    if body
        .get("previousMembers")
        .is_some_and(|prior| prior != &json!(roster))
    {
        return Err(json_err(
            StatusCode::CONFLICT,
            "成员名单已变更，请刷新后重试",
        ));
    }
    Ok(())
}

// Only explicit, separately confirmed removals unassign a member. A regular
// project PATCH still rejects dropping assigned members from a stale roster.
fn remove_member(
    store: &Store,
    catalog: Catalog,
    id: &str,
    name: &str,
    headers: &HeaderMap,
    body: &Value,
) -> ApiResult {
    let mut project = catalog.project(id)?;
    check_previous(body, &project.members)?;
    if !project.members.iter().any(|m| m == name) {
        return Err(json_err(
            StatusCode::CONFLICT,
            "该成员已移出项目，请刷新名单",
        ));
    }
    if catalog.unreadable_groups > 0 {
        return Err(json_err(
            StatusCode::CONFLICT,
            "暂时无法确认小组归属，请先恢复无法读取的工作坊",
        ));
    }
    if let Some(roles) = &mut project.roles {
        roles.remove(headers, name)?;
    }
    project.materialize(store)?;
    project.members.retain(|m| m != name);
    project.updated_at = Utc::now().to_rfc3339();
    let mut originals = Vec::new();
    let update = (|| {
        for group in catalog.groups.iter().filter(|g| g["localProjectId"] == id) {
            let roster = group["memberNames"]
                .as_array()
                .ok_or_else(|| storage("无法读取小组名单"))?;
            if !roster.iter().any(|m| m == name) {
                continue;
            }
            let mut ws = store
                .load_workshop(group["id"].as_str().unwrap_or_default())
                .ok_or_else(|| storage("无法打开小组工作坊"))?;
            let original = ws.clone();
            ws["members"] = json!(roster
                .iter()
                .filter_map(Value::as_str)
                .filter(|m| *m != name)
                .collect::<Vec<_>>()
                .join(", "));
            ws["localProjectId"] = json!(id);
            persist_workshop(store, &mut ws)?;
            originals.push(original);
        }
        project.write(store)
    })();
    if let Err(error) = update {
        for original in &mut originals {
            store
                .save_workshop_preserving_timestamp(original, true)
                .map_err(storage)?;
        }
        return Err(error);
    }
    project_response(Catalog::read(store, catalog.org_id)?, project)
}

// Only SQLite project IDs are accepted for explicit desktop recovery.
// The source ID is also the local ID, so a retry cannot create a duplicate.
fn import_id(value: &Value) -> Result<&str> {
    let id = value.as_str().unwrap_or_default();
    let hex = id.strip_prefix("proj-").unwrap_or_default();
    if hex.len() != 32
        || !hex
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    {
        return Err(invalid("本机导入项目编号无效"));
    }
    Ok(id)
}

fn project_response(catalog: Catalog, project: Project) -> ApiResult {
    let mut out = catalog.response();
    out["project"] = json!(project);
    Ok(Json(out))
}

fn save_project(
    state: &AppState,
    scope: ProjectScope,
    id: Option<String>,
    headers: &HeaderMap,
    body: Value,
) -> ApiResult {
    if body.get("roles").is_some() || body.get("roleChange").is_some() {
        return Err(invalid("请单独调整项目角色"));
    }
    with_catalog(state, scope.org_id, |store, catalog| {
        let mut p = match (id, body.get("importId")) {
            (Some(id), _) => catalog.project(&id)?,
            (None, Some(value)) => {
                let id = import_id(value)?;
                if let Some(existing) = catalog.projects.get(id).cloned() {
                    return project_response(catalog, existing);
                }
                if catalog.missing_parents.contains(id)
                    || directory(store)
                        .join(format!("{id}.json"))
                        .try_exists()
                        .map_err(storage)?
                {
                    return Err(json_err(
                        StatusCode::CONFLICT,
                        "原项目无法读取或不属于当前目录，已保留本机数据",
                    ));
                }
                Project::new(id.to_string(), catalog.org_id.clone())
            }
            (None, None) => Project::new(
                format!("project-{}", Uuid::new_v4().simple()),
                catalog.org_id.clone(),
            ),
        };
        if let Some(roles) = &p.roles {
            roles.check_edit(headers, &body)?;
        }
        p.title = field(&body, "title", &p.title, "请填写项目名称")?;
        let requested = members(&body)?;
        if let Some(roster) = &requested {
            check_previous(&body, &p.members)?;
            for group in catalog
                .groups
                .iter()
                .filter(|g| g["localProjectId"] == p.id)
            {
                for name in group["memberNames"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                {
                    if !roster.iter().any(|n| n == name) {
                        return Err(json_err(
                            StatusCode::CONFLICT,
                            format!("请先将「{name}」从小组中移除，再移出项目"),
                        ));
                    }
                }
            }
        }
        p.update_roster(headers, requested, &body)?;
        if let Some(tags) = body["tags"].as_array() {
            p.tags = normalize_tags(tags);
        }
        p.update_courses(&body)?;
        if (body.get("courseTags").is_some() || body.get("tags").is_some())
            && p.tags.len() + p.course_tags.len() + usize::from(!p.course_tag.is_empty())
                > MAX_PROJECT_LABELS
        {
            return Err(invalid("课程和其他标签合计最多 19 个"));
        }
        p.updated_at = Utc::now().to_rfc3339();
        p.save(store, cover_image(&body)?)?;
        project_response(Catalog::read(store, catalog.org_id)?, p)
    })
}

async fn remove(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(scope): Query<ProjectScope>,
    headers: HeaderMap,
) -> ApiResult {
    with_catalog(&state, scope.org_id, |store, catalog| {
        let p = catalog.project(&id)?;
        if let Some(roles) = &p.roles {
            roles.require_founder(&headers)?;
        }
        if catalog.unreadable_groups > 0 {
            return Err(json_err(
                StatusCode::CONFLICT,
                "无法确认未能读取的小组归属，请先恢复数据再删除项目",
            ));
        }
        if catalog.groups.iter().any(|w| w["localProjectId"] == id) {
            return Err(json_err(StatusCode::CONFLICT, "请先移除项目内的所有小组"));
        }
        fs::remove_file(p.path(store)).map_err(storage)?;
        store.remove_cover(&id);
        Ok(Json(Catalog::read(store, catalog.org_id)?.response()))
    })
}

async fn create_group(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(scope): Query<ProjectScope>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult {
    save_group(&state, scope, id, None, &headers, body)
}

async fn edit_group(
    State(state): State<Arc<AppState>>,
    Path((pid, wid)): Path<(String, String)>,
    Query(scope): Query<ProjectScope>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult {
    save_group(&state, scope, pid, Some(wid), &headers, body)
}

fn save_group(
    state: &AppState,
    scope: ProjectScope,
    pid: String,
    wid: Option<String>,
    headers: &HeaderMap,
    body: Value,
) -> ApiResult {
    with_catalog(state, scope.org_id, |store, catalog| {
        let mut project = catalog.project(&pid)?;
        let mut ws = if let Some(id) = wid {
            catalog.group(&pid, &id)?;
            store
                .load_workshop(&id)
                .ok_or_else(|| storage("无法打开小组工作坊"))?
        } else {
            let mut ws = store.create_empty_workshop(&project.title, "", "");
            if let Some(model) = body.pointer("/engine/model").and_then(Value::as_str) {
                ws["engine"]["model"] = json!(model);
            }
            if let Some(lang @ ("en" | "zh")) = body.pointer("/engine/lang").and_then(Value::as_str)
            {
                ws["engine"]["lang"] = json!(lang);
            }
            if let Some(port) = body.pointer("/engine/port").and_then(Value::as_u64) {
                ws["engine"]["port"] = json!(port);
            }
            ws
        };
        let name = field(
            &body,
            "teamName",
            ws["teamName"].as_str().unwrap_or_default(),
            "请填写小组名称",
        )?;
        let previous = names(&ws, ws["members"].as_str().unwrap_or_default());
        check_previous(&body, &previous)?;
        let requested = members(&body)?;
        let roster = requested.as_deref().unwrap_or(&previous);
        if let Some(roles) = &project.roles {
            roles.check_group(headers, &previous, roster, false)?;
        }
        project.check_roster(roster).map_err(invalid)?;
        project
            .check_assignment(
                &catalog.groups,
                ws["id"].as_str().unwrap_or_default(),
                roster,
            )
            .map_err(|message| json_err(StatusCode::CONFLICT, message))?;
        if let Some(details) = body.get("localGroupDetails") {
            if !details.is_object() {
                return Err(invalid("小组资料格式无效"));
            }
            // Keep directory metadata separate from the six workshop steps.
            let mut clean = json!({});
            for key in ["description", "task", "scenario"] {
                if let Some(input) = details.get(key) {
                    let value = input
                        .as_str()
                        .ok_or_else(|| invalid("小组资料格式无效"))?
                        .trim();
                    if value.encode_utf16().count() > 500 {
                        return Err(invalid("每项小组资料最多 500 个字符"));
                    }
                    if !value.is_empty() {
                        clean[key] = json!(value);
                    }
                }
            }
            ws["localGroupDetails"] = clean;
        }
        project.materialize(store)?;
        ws["localProjectId"] = json!(pid);
        ws["title"] = json!(project.title);
        ws["teamName"] = json!(name);
        ws["members"] = json!(roster.join(", "));
        if let Some(tags) = body["tags"].as_array() {
            ws["tags"] = json!(normalize_tags(tags));
        }
        save_workshop(store, &mut ws, cover_image(&body)?)?;
        let mut out = Catalog::read(store, catalog.org_id)?.response();
        out["workshop"] = ws;
        Ok(Json(out))
    })
}

async fn join_group(
    State(state): State<Arc<AppState>>,
    Path((pid, wid)): Path<(String, String)>,
    Query(scope): Query<ProjectScope>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult {
    if scope.org_id.is_none() || body != json!({}) {
        return Err(invalid("请在当前组织中以本人身份加入小组"));
    }
    with_catalog(&state, scope.org_id, |store, catalog| {
        let project = catalog.project(&pid)?;
        catalog.group(&pid, &wid)?;
        let member = project.joining_member(&headers)?;
        if catalog.unreadable_groups > 0 {
            return Err(json_err(
                StatusCode::CONFLICT,
                "暂时无法确认小组归属，请先恢复无法读取的工作坊",
            ));
        }
        let mut ws = store
            .load_workshop(&wid)
            .ok_or_else(|| storage("无法打开小组工作坊"))?;
        let mut roster = names(&ws, ws["members"].as_str().unwrap_or_default());
        if roster.contains(member) {
            return Ok(Json(catalog.response()));
        }
        roster.push(member.clone());
        project.check_roster(&roster).map_err(invalid)?;
        project
            .check_assignment(&catalog.groups, &wid, &roster)
            .map_err(|message| json_err(StatusCode::CONFLICT, message))?;
        ws["localProjectId"] = json!(pid);
        ws["members"] = json!(roster.join(", "));
        persist_workshop(store, &mut ws)?;
        Ok(Json(Catalog::read(store, catalog.org_id)?.response()))
    })
}

async fn remove_group(
    State(state): State<Arc<AppState>>,
    Path((pid, wid)): Path<(String, String)>,
    Query(scope): Query<ProjectScope>,
    headers: HeaderMap,
) -> ApiResult {
    with_catalog(&state, scope.org_id, |store, catalog| {
        catalog.group(&pid, &wid)?;
        let mut project = catalog.project(&pid)?;
        if let Some(roles) = &project.roles {
            let ws = store
                .load_workshop(&wid)
                .ok_or_else(|| storage("无法打开小组工作坊"))?;
            roles.check_group(
                &headers,
                &names(&ws, ws["members"].as_str().unwrap_or_default()),
                &[],
                true,
            )?;
        }
        project.materialize(store)?;
        store.delete_workshop(&wid).map_err(storage)?;
        Ok(Json(Catalog::read(store, catalog.org_id)?.response()))
    })
}

#[cfg(test)]
mod tests;
