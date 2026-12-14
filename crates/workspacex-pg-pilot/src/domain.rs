//! Domain types, strict contract validation, lifecycle status filtering, and
//! permission visibility rules for `GET /canvas/templates`.
//!
//! Mirrors the single-source TypeScript contracts & domain rules:
//! - `packages/contracts/src/canvas.ts` (`operations.listTemplates`, `SectionDef`, `TemplateVisibility`, `PaperSize`)
//! - `apps/api/src/application/canvas/list-templates.ts` (`statusesFor`, `listTemplates`)
//! - `apps/api/src/domain/identity/permission-decision.ts` (`decide`)
//! - `apps/api/src/domain/canvas/template-lifecycle.ts` (`canCreateNewBinding`)
//! - `apps/api/src/domain/org-id.ts` (`OrgId`, `PLATFORM_ORG_ID`, `isPlatformOwned`)

use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Platform catalog organization ID (`packages/contracts/src/ai-catalog-admin.ts`).
pub const PLATFORM_ORG_ID: &str = "org-platform";

/// Whether a template row belongs to the global read-only platform library (B2).
pub fn is_platform_owned(org_id: &str) -> bool {
    org_id == PLATFORM_ORG_ID
}

/// Branded organization identifier: lowercase alphanumerics and hyphens, 1-64 chars,
/// starting with an alphanumeric character (`^[a-z0-9][a-z0-9-]{0,63}$`).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct OrgId(String);

impl OrgId {
    pub fn parse(raw: impl Into<String>) -> Result<Self, QueryValidationError> {
        let s = raw.into();
        if is_valid_org_id(&s) {
            Ok(Self(s))
        } else {
            Err(QueryValidationError::MalformedOrgId)
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for OrgId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

pub fn is_valid_org_id(v: &str) -> bool {
    let bytes = v.as_bytes();
    if bytes.is_empty() || bytes.len() > 64 {
        return false;
    }
    let first = bytes[0];
    if !(first.is_ascii_lowercase() || first.is_ascii_digit()) {
        return false;
    }
    bytes
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

/// Organization-level role (`org_memberships.org_role`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OrgRole {
    Admin,
    Lead,
    Consultant,
    Compliance,
}

impl OrgRole {
    pub fn parse_db(raw: &str) -> Option<Self> {
        match raw {
            "admin" => Some(Self::Admin),
            "lead" => Some(Self::Lead),
            "consultant" => Some(Self::Consultant),
            "compliance" => Some(Self::Compliance),
            _ => None,
        }
    }
}

/// Caller's membership in a specific organization (`org_memberships` row).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrgMembership {
    pub org_role: OrgRole,
    /// Single team membership per org (O-12).
    pub team_id: Option<String>,
}

/// Template lifecycle status (`canvas_templates.status`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TemplateStatus {
    Draft,
    Trial,
    Published,
    Archived,
}

impl TemplateStatus {
    pub const ALL: [Self; 4] = [Self::Draft, Self::Trial, Self::Published, Self::Archived];

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Trial => "trial",
            Self::Published => "published",
            Self::Archived => "archived",
        }
    }

    pub fn parse_db(raw: &str) -> Option<Self> {
        match raw {
            "draft" => Some(Self::Draft),
            "trial" => Some(Self::Trial),
            "published" => Some(Self::Published),
            "archived" => Some(Self::Archived),
            _ => None,
        }
    }
}

/// Template visibility scope (`TemplateVisibility` === `identity.VisibilityScope`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TemplateVisibility {
    #[serde(rename = "org-wide")]
    OrgWide,
    #[serde(rename = "team-only")]
    TeamOnly,
}

impl TemplateVisibility {
    pub fn parse_db(raw: &str) -> Option<Self> {
        match raw {
            "org-wide" => Some(Self::OrgWide),
            "team-only" => Some(Self::TeamOnly),
            _ => None,
        }
    }
}

/// ISO 216 landscape paper presets (`PaperSize`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PaperSize {
    A1,
    A3,
    A4,
}

impl PaperSize {
    pub fn parse_db(raw: &str) -> Option<Self> {
        match raw {
            "A1" => Some(Self::A1),
            "A3" => Some(Self::A3),
            "A4" => Some(Self::A4),
            _ => None,
        }
    }
}

/// Whether template geometry is backfill-derived or human-edited (#2221).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TemplateLayoutSource {
    #[serde(rename = "builtin-derived")]
    BuiltinDerived,
    #[serde(rename = "user-edited")]
    UserEdited,
}

impl TemplateLayoutSource {
    pub fn parse_db(raw: &str) -> Option<Self> {
        match raw {
            "builtin-derived" => Some(Self::BuiltinDerived),
            "user-edited" => Some(Self::UserEdited),
            _ => None,
        }
    }
}

/// Query filter enum for `GET /canvas/templates`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TemplateFilter {
    All,
    Published,
    Draft,
    Archived,
}

impl TemplateFilter {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "all" => Some(Self::All),
            "published" => Some(Self::Published),
            "draft" => Some(Self::Draft),
            "archived" => Some(Self::Archived),
            _ => None,
        }
    }
}

/// Section field data type (`SectionFieldType`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum SectionFieldType {
    #[serde(rename = "便利贴列表")]
    StickyList,
    #[serde(rename = "短文本")]
    ShortText,
    #[serde(rename = "长文本")]
    LongText,
    #[serde(rename = "文本对象")]
    TextObject,
}

/// Sticky overflow rendering mode (`SectionLayout.overflow`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum SectionOverflow {
    #[serde(rename = "缩小字号")]
    ShrinkFont,
    #[serde(rename = "叠放")]
    Stack,
    #[serde(rename = "截断")]
    Truncate,
}

/// Explicit grid layout for a canvas template section (`SectionLayout`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SectionLayout {
    pub col: u32,
    pub row: u32,
    pub w: u32,
    pub h: u32,
    pub cols: u32,
    pub max: u32,
    pub tone: u32,
    pub overflow: SectionOverflow,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextAlign {
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextValign {
    Top,
    Middle,
    Bottom,
}

/// Canvas template section definition (`SectionDef` in `packages/contracts/src/canvas.ts`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SectionDef {
    pub section_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "type")]
    pub field_type: Option<SectionFieldType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ai_hint: Option<Option<String>>,
    pub order: u32,
    pub required: bool,
    /// Always serialized (including `null`) to match `z.number().int().positive().nullable()`.
    pub capacity: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layout: Option<Option<SectionLayout>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_weight: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hide_field_title: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub align: Option<TextAlign>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub valign: Option<TextValign>,
}

/// Contract output item for `GET /canvas/templates` (`listTemplates.out.templates[i]`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CanvasTemplateListing {
    pub key: String,
    pub display_name: String,
    pub version: i32,
    pub status: TemplateStatus,
    pub builtin: bool,
    pub visibility: TemplateVisibility,
    pub underlying_type: String,
    pub sections: Vec<SectionDef>,
    pub usage_count: u64,
    pub tags: Vec<String>,
    pub title: String,
    pub footer: String,
    pub prompt_text: String,
    pub recommend_after: Vec<String>,
    pub size: PaperSize,
    pub grid_cols: i32,
    pub grid_rows: i32,
    pub platform: bool,
    pub layout_source: TemplateLayoutSource,
    pub created_at: String,
    pub updated_at: String,
}

/// Contract response envelope for `GET /canvas/templates` (`listTemplates.out`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListTemplatesResponse {
    pub templates: Vec<CanvasTemplateListing>,
}

/// Visibility facts kept separate from the disclosed listing (`CanvasTemplateScopeFacts`).
/// `owner_team_id` is NEVER serialized in `CanvasTemplateListing`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CanvasTemplateScopeFacts {
    pub key: String,
    pub version: i32,
    pub scope: TemplateVisibility,
    pub owner_team_id: Option<String>,
}

/// Repository output: scope facts + listing payload, matching `GuardedCanvasTemplate`.
#[derive(Debug, Clone, PartialEq)]
pub struct GuardedCanvasTemplate {
    pub facts: CanvasTemplateScopeFacts,
    pub listing: CanvasTemplateListing,
}

/// Validated input for `GET /canvas/templates` (`listTemplates.in`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListTemplatesQuery {
    pub org_id: OrgId,
    pub filter: Option<TemplateFilter>,
    pub for_binding: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum QueryValidationError {
    #[error("missing required query parameter: orgId")]
    MissingOrgId,
    #[error("malformed orgId")]
    MalformedOrgId,
    #[error("invalid filter value: {0}")]
    InvalidFilter(String),
    #[error("forBinding must be literal \"true\" or \"false\", got: {0}")]
    InvalidForBinding(String),
    #[error("unknown query parameter: {0}")]
    UnknownParam(String),
    #[error("duplicate query parameter: {0}")]
    DuplicateParam(String),
    #[error("invalid percent-encoding in query string")]
    InvalidEncoding,
}

/// Strict parser for `GET /canvas/templates` query string matching `listTemplates.in.strict()`.
///
/// Rules:
/// - `orgId` is required and must be a valid `OrgId`.
/// - `filter` is optional; if present must be one of `all`, `published`, `draft`, `archived`.
/// - `forBinding` is optional; if present must be literal `"true"` or `"false"`.
/// - Unknown or duplicate query parameters are rejected (400).
pub fn parse_list_templates_query(
    raw_query: Option<&str>,
) -> Result<ListTemplatesQuery, QueryValidationError> {
    let raw = raw_query.unwrap_or("");
    let mut org_id: Option<String> = None;
    let mut filter: Option<TemplateFilter> = None;
    let mut for_binding: Option<bool> = None;

    if !raw.is_empty() {
        for pair in raw.split('&') {
            if pair.is_empty() {
                continue;
            }
            let (raw_k, raw_v) = match pair.split_once('=') {
                Some((k, v)) => (k, v),
                None => (pair, ""),
            };
            let key = percent_decode(raw_k)?;
            let val = percent_decode(raw_v)?;

            match key.as_str() {
                "orgId" => {
                    if org_id.is_some() {
                        return Err(QueryValidationError::DuplicateParam(key));
                    }
                    org_id = Some(val);
                }
                "filter" => {
                    if filter.is_some() {
                        return Err(QueryValidationError::DuplicateParam(key));
                    }
                    let parsed = TemplateFilter::parse(&val)
                        .ok_or(QueryValidationError::InvalidFilter(val))?;
                    filter = Some(parsed);
                }
                "forBinding" => {
                    if for_binding.is_some() {
                        return Err(QueryValidationError::DuplicateParam(key));
                    }
                    let parsed = match val.as_str() {
                        "true" => true,
                        "false" => false,
                        _ => return Err(QueryValidationError::InvalidForBinding(val)),
                    };
                    for_binding = Some(parsed);
                }
                _ => return Err(QueryValidationError::UnknownParam(key)),
            }
        }
    }

    let org_id_raw = org_id.ok_or(QueryValidationError::MissingOrgId)?;
    let org_id = OrgId::parse(org_id_raw)?;

    Ok(ListTemplatesQuery {
        org_id,
        filter,
        for_binding,
    })
}

fn percent_decode(input: &str) -> Result<String, QueryValidationError> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' => {
                if i + 2 >= bytes.len() {
                    return Err(QueryValidationError::InvalidEncoding);
                }
                let hi = hex_val(bytes[i + 1]).ok_or(QueryValidationError::InvalidEncoding)?;
                let lo = hex_val(bytes[i + 2]).ok_or(QueryValidationError::InvalidEncoding)?;
                out.push((hi << 4) | lo);
                i += 3;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).map_err(|_| QueryValidationError::InvalidEncoding)
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// I-5 / O-10: only `published` templates may be newly bound to an agenda segment.
pub fn can_create_new_binding(status: TemplateStatus) -> bool {
    status == TemplateStatus::Published
}

/// Exact Rust port of `statusesFor` in `apps/api/src/application/canvas/list-templates.ts`.
///
/// - `for_binding == Some(true)` restricts to `can_create_new_binding` (`[Published]`).
/// - `filter` omitted or `All` excludes `Archived` (#2366).
/// - Result is the intersection: e.g. `for_binding=true` & `filter=archived` => `[]`.
pub fn statuses_for(
    filter: Option<TemplateFilter>,
    for_binding: Option<bool>,
) -> Vec<TemplateStatus> {
    let by_binding: Vec<TemplateStatus> = if for_binding == Some(true) {
        TemplateStatus::ALL
            .into_iter()
            .filter(|s| can_create_new_binding(*s))
            .collect()
    } else {
        TemplateStatus::ALL.to_vec()
    };

    let by_filter: Vec<TemplateStatus> = match filter {
        None | Some(TemplateFilter::All) => TemplateStatus::ALL
            .into_iter()
            .filter(|s| *s != TemplateStatus::Archived)
            .collect(),
        Some(TemplateFilter::Published) => vec![TemplateStatus::Published],
        Some(TemplateFilter::Draft) => vec![TemplateStatus::Draft],
        Some(TemplateFilter::Archived) => vec![TemplateStatus::Archived],
    };

    by_binding
        .into_iter()
        .filter(|s| by_filter.contains(s))
        .collect()
}

/// Permission denial reason codes matching `apps/api/src/domain/identity/permission-decision.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PermissionReason {
    #[serde(rename = "NO_ORG_MEMBERSHIP")]
    NoOrgMembership,
    #[serde(rename = "ORG_SCOPE_DENIED")]
    OrgScopeDenied,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrgLayerVerdict {
    pub role: Option<OrgRole>,
    pub team_id: Option<String>,
    pub passed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopeLayerVerdict {
    pub scope: TemplateVisibility,
    pub passed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CapabilityVisibilityDecision {
    pub allowed: bool,
    pub org_layer: OrgLayerVerdict,
    pub scope_layer: ScopeLayerVerdict,
    pub reason_code: Option<PermissionReason>,
}

/// Exact Rust port of `decideCapabilityVisibility` -> `decide` (with `project: null`)
/// from `apps/api/src/domain/identity/permission-decision.ts`.
pub fn decide_capability_visibility(
    membership: Option<&OrgMembership>,
    scope: TemplateVisibility,
    owner_team_id: Option<&str>,
) -> CapabilityVisibilityDecision {
    let org_role = membership.map(|m| m.org_role);
    let requester_team_id = membership.and_then(|m| m.team_id.as_deref());

    let org_passed = org_role.is_some();
    let scope_passed = match scope {
        TemplateVisibility::OrgWide => true,
        TemplateVisibility::TeamOnly => {
            requester_team_id.is_some() && requester_team_id == owner_team_id
        }
    };

    let org_layer = OrgLayerVerdict {
        role: org_role,
        team_id: requester_team_id.map(str::to_owned),
        passed: org_passed && scope_passed,
    };
    let scope_layer = ScopeLayerVerdict {
        scope,
        passed: scope_passed,
    };

    if !org_passed {
        return CapabilityVisibilityDecision {
            allowed: false,
            org_layer,
            scope_layer,
            reason_code: Some(PermissionReason::NoOrgMembership),
        };
    }
    if !scope_passed {
        return CapabilityVisibilityDecision {
            allowed: false,
            org_layer,
            scope_layer,
            reason_code: Some(PermissionReason::OrgScopeDenied),
        };
    }

    CapabilityVisibilityDecision {
        allowed: true,
        org_layer,
        scope_layer,
        reason_code: None,
    }
}

/// Convenience predicate wrapping `decide_capability_visibility`.
pub fn is_template_visible(
    membership: Option<&OrgMembership>,
    visibility: TemplateVisibility,
    owner_team_id: Option<&str>,
) -> bool {
    decide_capability_visibility(membership, visibility, owner_team_id).allowed
}

/// Exact Rust port of `generateDefaultPromptText` in
/// `apps/api/src/domain/canvas/builtin-template-config.ts`.
pub fn generate_default_prompt_text(display_name: &str, sections: &[SectionDef]) -> String {
    let header: Vec<&str> = sections
        .iter()
        .filter(|s| s.field_type == Some(SectionFieldType::ShortText))
        .map(|s| s.name.as_str())
        .collect();
    let body: Vec<&str> = sections
        .iter()
        .filter(|s| s.field_type != Some(SectionFieldType::ShortText))
        .map(|s| s.name.as_str())
        .collect();

    let mut lines = vec![format!(
        "你是工作坊引导师。请基于访谈记录或对话上下文，为「{display_name}」产出结构化内容。"
    )];
    if !header.is_empty() {
        lines.push(format!("先填写表头信息：{}。", header.join("、")));
    }
    lines.push("围绕以下分区逐条产出要点（每条一句简洁的话，紧扣该分区的含义）：".to_string());
    for name in body {
        lines.push(format!("- {name}"));
    }
    lines.join("\n")
}

/// Exact Rust port of `BUILTIN_RECOMMEND_AFTER` in
/// `apps/api/src/domain/canvas/builtin-template-config.ts`.
pub fn builtin_recommend_after(key: &str) -> Vec<String> {
    let slice: &[&str] = match key {
        "persona" => &["journey-map", "empathy", "jtbd"],
        "empathy" => &["hmw", "jtbd"],
        "journey-map" => &["hmw", "storyboard"],
        "jtbd" => &["value-proposition", "hmw"],
        "hmw" => &["value-proposition", "storyboard"],
        "value-proposition" => &["adlib", "bmc"],
        "adlib" => &["bmc"],
        "bmc" => &["mvp", "three-horizons"],
        "ai-bmc" => &["mvp"],
        "ai-strategy" => &["ai-bmc", "three-horizons"],
        "pestel" => &["swot"],
        "swot" => &["three-horizons", "bmc"],
        "three-horizons" => &["mvp"],
        "golden-circle" => &["adlib", "storyboard"],
        "freytag" => &["storyboard"],
        "three-lenses" => &["hmw"],
        "burger" => &["hmw"],
        _ => &[],
    };
    slice.iter().map(|s| (*s).to_string()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn query_validation_accepts_valid_inputs() {
        let q = parse_list_templates_query(Some("orgId=org-acme")).unwrap();
        assert_eq!(q.org_id.as_str(), "org-acme");
        assert_eq!(q.filter, None);
        assert_eq!(q.for_binding, None);

        let q2 = parse_list_templates_query(Some(
            "orgId=org-1&filter=published&forBinding=true",
        ))
        .unwrap();
        assert_eq!(q2.org_id.as_str(), "org-1");
        assert_eq!(q2.filter, Some(TemplateFilter::Published));
        assert_eq!(q2.for_binding, Some(true));

        let q3 = parse_list_templates_query(Some("orgId=org-1&forBinding=false&filter=archived"))
            .unwrap();
        assert_eq!(q3.filter, Some(TemplateFilter::Archived));
        assert_eq!(q3.for_binding, Some(false));
    }

    #[test]
    fn query_validation_rejects_invalid_inputs() {
        assert_eq!(
            parse_list_templates_query(None),
            Err(QueryValidationError::MissingOrgId)
        );
        assert_eq!(
            parse_list_templates_query(Some("filter=all")),
            Err(QueryValidationError::MissingOrgId)
        );
        assert_eq!(
            parse_list_templates_query(Some("orgId=INVALID_UPPER")),
            Err(QueryValidationError::MalformedOrgId)
        );
        assert_eq!(
            parse_list_templates_query(Some("orgId=org-1&forBinding=1")),
            Err(QueryValidationError::InvalidForBinding("1".into()))
        );
        assert_eq!(
            parse_list_templates_query(Some("orgId=org-1&forBinding=yes")),
            Err(QueryValidationError::InvalidForBinding("yes".into()))
        );
        assert_eq!(
            parse_list_templates_query(Some("orgId=org-1&filter=trial")),
            Err(QueryValidationError::InvalidFilter("trial".into()))
        );
        assert_eq!(
            parse_list_templates_query(Some("orgId=org-1&extra=foo")),
            Err(QueryValidationError::UnknownParam("extra".into()))
        );
        assert_eq!(
            parse_list_templates_query(Some("orgId=org-1&orgId=org-2")),
            Err(QueryValidationError::DuplicateParam("orgId".into()))
        );
    }

    #[test]
    fn statuses_for_matches_i5_and_issue_2366() {
        // Default and filter=all both exclude archived (#2366)
        assert_eq!(
            statuses_for(None, None),
            vec![
                TemplateStatus::Draft,
                TemplateStatus::Trial,
                TemplateStatus::Published,
            ]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::All), None),
            vec![
                TemplateStatus::Draft,
                TemplateStatus::Trial,
                TemplateStatus::Published,
            ]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::All), Some(false)),
            vec![
                TemplateStatus::Draft,
                TemplateStatus::Trial,
                TemplateStatus::Published,
            ]
        );
        // Specific filters
        assert_eq!(
            statuses_for(Some(TemplateFilter::Published), None),
            vec![TemplateStatus::Published]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::Draft), None),
            vec![TemplateStatus::Draft]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::Archived), None),
            vec![TemplateStatus::Archived]
        );
        // I-5: forBinding=true restricts to published only
        assert_eq!(
            statuses_for(None, Some(true)),
            vec![TemplateStatus::Published]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::All), Some(true)),
            vec![TemplateStatus::Published]
        );
        assert_eq!(
            statuses_for(Some(TemplateFilter::Published), Some(true)),
            vec![TemplateStatus::Published]
        );
        // Conflicting forBinding=true with draft/archived MUST yield empty set
        assert_eq!(statuses_for(Some(TemplateFilter::Draft), Some(true)), vec![]);
        assert_eq!(
            statuses_for(Some(TemplateFilter::Archived), Some(true)),
            vec![]
        );
    }

    #[test]
    fn visibility_decision_matches_permission_decision_ts() {
        let member_team_a = OrgMembership {
            org_role: OrgRole::Consultant,
            team_id: Some("team-a".into()),
        };
        let member_no_team = OrgMembership {
            org_role: OrgRole::Admin,
            team_id: None,
        };

        // Non-member denied with NO_ORG_MEMBERSHIP
        let d_none = decide_capability_visibility(None, TemplateVisibility::OrgWide, None);
        assert!(!d_none.allowed);
        assert_eq!(d_none.reason_code, Some(PermissionReason::NoOrgMembership));

        // Org-wide visible to any org member (with or without team)
        assert!(is_template_visible(
            Some(&member_team_a),
            TemplateVisibility::OrgWide,
            None
        ));
        assert!(is_template_visible(
            Some(&member_no_team),
            TemplateVisibility::OrgWide,
            None
        ));

        // Team-only visible ONLY to matching team
        assert!(is_template_visible(
            Some(&member_team_a),
            TemplateVisibility::TeamOnly,
            Some("team-a")
        ));
        let d_wrong_team = decide_capability_visibility(
            Some(&member_team_a),
            TemplateVisibility::TeamOnly,
            Some("team-b"),
        );
        assert!(!d_wrong_team.allowed);
        assert_eq!(d_wrong_team.reason_code, Some(PermissionReason::OrgScopeDenied));

        // Fail-closed: team-only with null owner_team_id is visible to NOBODY (even admin)
        assert!(!is_template_visible(
            Some(&member_no_team),
            TemplateVisibility::TeamOnly,
            None
        ));
        assert!(!is_template_visible(
            Some(&member_team_a),
            TemplateVisibility::TeamOnly,
            None
        ));
    }

    #[test]
    fn listing_serializes_exact_camel_case_contract() {
        let listing = CanvasTemplateListing {
            key: "persona".into(),
            display_name: "用户画像".into(),
            version: 1,
            status: TemplateStatus::Published,
            builtin: true,
            visibility: TemplateVisibility::OrgWide,
            underlying_type: "canvas".into(),
            sections: vec![SectionDef {
                section_id: "s1".into(),
                key: Some("goals".into()),
                name: "目标和需求".into(),
                field_type: Some(SectionFieldType::StickyList),
                ai_hint: None,
                order: 0,
                required: false,
                capacity: None,
                layout: Some(Some(SectionLayout {
                    col: 1,
                    row: 1,
                    w: 6,
                    h: 4,
                    cols: 3,
                    max: 6,
                    tone: 0,
                    overflow: SectionOverflow::ShrinkFont,
                })),
                content: None,
                color: None,
                font_size: None,
                font_weight: None,
                hide_field_title: None,
                align: None,
                valign: None,
            }],
            usage_count: 3,
            tags: vec!["UX".into()],
            title: "用户画像 Persona".into(),
            footer: "".into(),
            prompt_text: "prompt".into(),
            recommend_after: vec!["journey-map".into()],
            size: PaperSize::A1,
            grid_cols: 12,
            grid_rows: 8,
            platform: false,
            layout_source: TemplateLayoutSource::BuiltinDerived,
            created_at: "2026-08-26T00:00:00.000Z".into(),
            updated_at: "2026-08-26T00:00:00.000Z".into(),
        };

        let val = serde_json::to_value(&listing).unwrap();
        assert_eq!(val["key"], "persona");
        assert_eq!(val["displayName"], "用户画像");
        assert_eq!(val["usageCount"], 3);
        assert_eq!(val["underlyingType"], "canvas");
        assert_eq!(val["visibility"], "org-wide");
        assert_eq!(val["layoutSource"], "builtin-derived");
        assert_eq!(val["gridCols"], 12);
        assert_eq!(val["gridRows"], 8);
        assert_eq!(val["platform"], false);
        assert_eq!(val["sections"][0]["sectionId"], "s1");
        assert_eq!(val["sections"][0]["type"], "便利贴列表");
        assert!(val["sections"][0]["capacity"].is_null());
        assert_eq!(val["sections"][0]["layout"]["overflow"], "缩小字号");
    }
}
