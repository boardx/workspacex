//! Local role bindings share the project file and the catalog mutation lock.
//! The actor is an opaque, organization-scoped hint from the desktop host.
//! It carries no cloud credentials or authority, even for a project founder.
use super::*;
use std::collections::BTreeSet;

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Roles {
    founder: String,
    admins: BTreeSet<String>,
    accounts: BTreeMap<String, String>,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Role {
    Admin,
    Member,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RoleChange {
    name: String,
    role: Role,
    previous_role: Role,
    account_key: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MemberKey {
    name: String,
    key: String,
}

fn denied() -> Response {
    json_err(
        StatusCode::FORBIDDEN,
        "当前账号无权进行此操作，请刷新项目成员",
    )
}

fn valid_key(key: &str) -> bool {
    key.len() == 64
        && key
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

fn actor(headers: &HeaderMap) -> Result<&str> {
    headers
        .get("x-aidt-local-actor")
        .and_then(|v| v.to_str().ok())
        .filter(|key| *key == "device" || valid_key(key))
        .ok_or_else(denied)
}

impl Roles {
    fn current(&self, headers: &HeaderMap) -> Result<&String> {
        let key = actor(headers)?;
        self.accounts
            .iter()
            .find_map(|(name, account)| (account == key).then_some(name))
            .ok_or_else(denied)
    }

    pub(super) fn require_founder(&self, headers: &HeaderMap) -> Result<()> {
        if *self.current(headers)? != self.founder {
            return Err(denied());
        }
        Ok(())
    }

    pub(super) fn check_edit(&self, headers: &HeaderMap, body: &Value) -> Result<()> {
        let current = self.current(headers)?;
        let roster_only = body.get("members").is_some()
            && body.as_object().is_some_and(|fields| {
                fields
                    .keys()
                    .all(|k| matches!(k.as_str(), "members" | "previousMembers" | "memberKeys"))
            });
        if *current != self.founder && !(self.admins.contains(current) && roster_only) {
            return Err(denied());
        }
        Ok(())
    }

    // A device-only project can be explicitly moved to the selected org.
    // Bind its local founder once, never transfer an existing account.
    pub(super) fn assign_to_org(&mut self, headers: &HeaderMap) -> Result<()> {
        let key = actor(headers)?;
        if self.accounts.get(&self.founder).map(String::as_str) != Some("device") {
            return self.require_founder(headers);
        }
        if self.accounts.len() != 1 {
            return Err(invalid("请先核对本机账号绑定"));
        }
        self.accounts.insert(self.founder.clone(), key.to_owned());
        Ok(())
    }

    fn bind(&mut self, name: String, key: String) -> Result<()> {
        if !valid_key(&key)
            || self.accounts.contains_key(&name)
            || self.accounts.values().any(|k| *k == key)
        {
            return Err(invalid("成员账号无效或已绑定，请刷新名单后重试"));
        }
        self.accounts.insert(name, key);
        Ok(())
    }

    pub(super) fn remove(&mut self, headers: &HeaderMap, name: &str) -> Result<()> {
        let current = self.current(headers)?;
        if name == self.founder
            || (*current != self.founder
                && (!self.admins.contains(current) || self.admins.contains(name)))
        {
            return Err(denied());
        }
        self.admins.remove(name);
        self.accounts.remove(name);
        Ok(())
    }

    pub(super) fn check_group(
        &self,
        headers: &HeaderMap,
        before: &[String],
        after: &[String],
        deleting: bool,
    ) -> Result<()> {
        let current = self.current(headers)?;
        if *current == self.founder {
            return Ok(());
        }
        if self.admins.contains(current) {
            // Deleting a group is also a change of assignment for every member.
            if std::iter::once(&self.founder)
                .chain(&self.admins)
                .any(|name| before.contains(name) != after.contains(name))
            {
                return Err(json_err(
                    StatusCode::FORBIDDEN,
                    "只有创始人能调整创始人或管理员的分组",
                ));
            }
        } else {
            // The editor serializes checked rows in project order, which can differ
            // from historical group order. Both lists are already deduplicated.
            if deleting
                || !before.contains(current)
                || before.len() != after.len()
                || before.iter().any(|name| !after.contains(name))
            {
                return Err(denied());
            }
        }
        Ok(())
    }
}

impl Project {
    // Self-service assignment never accepts a caller-supplied name. Only the
    // founder can change the assignment of a founder or administrator.
    pub(super) fn joining_member(&self, headers: &HeaderMap) -> Result<&String> {
        let roles = self.roles.as_ref().ok_or_else(denied)?;
        let name = roles.current(headers)?;
        if roles.accounts[name] == "device"
            || *name == roles.founder
            || roles.admins.contains(name)
            || !self.members.contains(name)
        {
            return Err(denied());
        }
        Ok(name)
    }

    fn set_founder(&mut self, headers: &HeaderMap, value: &Value) -> Result<()> {
        if self.roles.is_some() {
            return Err(json_err(StatusCode::CONFLICT, "创始人已确认，请刷新名单"));
        }
        let name = value.as_str().unwrap_or_default().trim().to_owned();
        if name.is_empty()
            || name.contains(SEPARATORS)
            || name.contains('@')
            || name.chars().any(char::is_control)
        {
            return Err(invalid("请填写有效的创始人姓名"));
        }
        let key = actor(headers)?;
        if !self.members.contains(&name) {
            self.members.insert(0, name.clone());
        }
        self.roles = Some(Roles {
            founder: name.clone(),
            admins: BTreeSet::new(),
            accounts: BTreeMap::from([(name, key.to_owned())]),
        });
        Ok(())
    }

    pub(super) fn edit_roles(&mut self, headers: &HeaderMap, body: &Value) -> Result<()> {
        if body.get("previousMembers").is_none() || body.as_object().map(|obj| obj.len()) != Some(2)
        {
            return Err(invalid("请单独调整项目角色并提供原成员名单"));
        }
        check_previous(body, &self.members)?;
        if let Some(name) = body.get("founder") {
            return self.set_founder(headers, name);
        }
        let roles = self
            .roles
            .as_mut()
            .ok_or_else(|| invalid("请先确认创始人"))?;
        roles.require_founder(headers)?;
        if let Some(value) = body.get("linkMember") {
            let link: MemberKey = serde_json::from_value(value.clone())
                .map_err(|_| invalid("请指定成员和关联账号"))?;
            if !self.members.contains(&link.name) || link.name == roles.founder {
                return Err(invalid("只能关联创始人以外的项目成员"));
            }
            return roles.bind(link.name, link.key);
        }
        let change: RoleChange = serde_json::from_value(body["roleChange"].clone())
            .map_err(|_| invalid("请指定成员和有效的角色"))?;
        if !self.members.contains(&change.name) || change.name == roles.founder {
            return Err(invalid("只能为创始人以外的项目成员调整角色"));
        }
        if roles.admins.contains(&change.name) != (change.previous_role == Role::Admin) {
            return Err(json_err(StatusCode::CONFLICT, "成员角色已变更，请刷新名单"));
        }
        if change.role == change.previous_role {
            return Err(invalid("成员角色没有变化"));
        }
        if change.role == Role::Admin {
            if let Some(key) = change.account_key {
                roles.bind(change.name.clone(), key)?;
            }
            roles.admins.insert(change.name);
        } else {
            if change.account_key.is_some() {
                return Err(invalid("取消管理员时不能绑定账号"));
            }
            roles.admins.remove(&change.name);
        }
        Ok(())
    }

    pub(super) fn update_roster(
        &mut self,
        headers: &HeaderMap,
        requested: Option<Vec<String>>,
        body: &Value,
    ) -> Result<()> {
        let previous = requested.map(|next| std::mem::replace(&mut self.members, next));
        if let Some(founder) = body.get("founder") {
            self.set_founder(headers, founder)?;
        }
        if let Some(keys) = body.get("memberKeys") {
            let previous = previous
                .as_ref()
                .ok_or_else(|| invalid("请提供新增成员名单"))?;
            let roles = self
                .roles
                .as_mut()
                .ok_or_else(|| invalid("请先确认创始人"))?;
            let entries: Vec<MemberKey> = serde_json::from_value(keys.clone())
                .map_err(|_| invalid("新增成员账号格式无效"))?;
            for entry in entries {
                if previous.contains(&entry.name) || !self.members.contains(&entry.name) {
                    return Err(invalid("只能绑定本次新增的成员"));
                }
                roles.bind(entry.name, entry.key)?;
            }
        }
        if let (Some(previous), Some(roles)) = (previous, &mut self.roles) {
            for name in previous.iter().filter(|name| !self.members.contains(name)) {
                roles.remove(headers, name)?;
            }
        }
        Ok(())
    }
}
