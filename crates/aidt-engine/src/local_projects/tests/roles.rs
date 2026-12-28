use super::*;

const OWNER: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ADMIN: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const MEMBER: &str = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

fn promote(name: &str, previous: &Value) -> Value {
    json!({"previousMembers":previous, "roleChange":{"name":name,"role":"admin","previousRole":"member"}})
}

async fn setup(app: &Fixture) -> String {
    let out = app
        .request_as(
            OWNER,
            Method::POST,
            "",
            json!({
                "title":"课程", "founder":"甲", "members":["乙","丙"],
                "memberKeys":[{"name":"乙","key":ADMIN},{"name":"丙","key":MEMBER}]
            }),
            200,
        )
        .await;
    let project = &out["project"];
    let path = format!("/{}", project["id"].as_str().unwrap());
    assert_eq!(project["members"], json!(["甲", "乙", "丙"]));
    assert_eq!(
        project["roles"],
        json!({"founder":"甲","admins":[],"accounts":{"甲":OWNER,"乙":ADMIN,"丙":MEMBER}})
    );
    app.request_as(
        OWNER,
        Method::PATCH,
        &path,
        promote("乙", &project["members"]),
        200,
    )
    .await;
    path
}

#[tokio::test]
async fn legacy_founder_requires_confirmation_and_keeps_original_roster_and_groups() {
    let mut app = Fixture::start().await;
    let list = json!(["乙", "甲"]);
    let id = app.create(json!({"title":"课程","members":list})).await;
    let path = format!("/{id}");
    let group = app
        .request(
            Method::POST,
            &format!("{path}/groups"),
            json!({"teamName":"海洋","members":["甲"]}),
            200,
        )
        .await;
    assert!(group["projects"][0].get("roles").is_none());
    let confirm = json!({"founder":"甲","previousMembers":list});
    app.request(Method::PATCH, &path, confirm.clone(), 403)
        .await;
    app.request_as(
        OWNER,
        Method::PATCH,
        &path,
        json!({"founder":"甲","previousMembers":[]}),
        409,
    )
    .await;
    app.request_as(
        OWNER,
        Method::PATCH,
        &path,
        json!({"founder":"甲","previousMembers":list,"members":[]}),
        400,
    )
    .await;
    app.request_as(OWNER, Method::PATCH, &path, confirm, 200)
        .await;
    app.request_as(
        ADMIN,
        Method::PATCH,
        &path,
        json!({"founder":"乙","previousMembers":list}),
        409,
    )
    .await;
    let mut change = promote("乙", &list);
    change["roleChange"]["accountKey"] = json!(ADMIN);
    app.request_as(OWNER, Method::PATCH, &path, change.clone(), 200)
        .await;
    app.request_as(OWNER, Method::PATCH, &path, change, 409)
        .await;
    app.restart().await;
    let saved = app.list().await;
    assert_eq!(saved["workshops"], group["workshops"]);
    assert_eq!(saved["projects"][0]["members"], list);
    assert_eq!(
        saved["projects"][0]["roles"],
        json!({"founder":"甲","admins":["乙"],"accounts":{"甲":OWNER,"乙":ADMIN}})
    );
    let revoke = json!({"roleChange":{"name":"乙","role":"member","previousRole":"admin"},"previousMembers":list});
    let demoted = app
        .request_as(OWNER, Method::PATCH, &path, revoke, 200)
        .await;
    assert_eq!(demoted["project"]["roles"]["admins"], json!([]));
    assert_eq!(demoted["project"]["roles"]["accounts"]["乙"], ADMIN);
    app.request_as(
        ADMIN,
        Method::PATCH,
        &path,
        json!({"members":["乙","甲","丙"]}),
        403,
    )
    .await;
}

#[tokio::test]
async fn roles_protect_project_and_roster_on_every_edit_and_do_not_survive_removal() {
    let app = Fixture::start().await;
    let path = setup(&app).await;
    let before = app.list().await;
    let previous = &before["projects"][0]["members"];
    for actor in ["", "device", "bad-key", MEMBER, ADMIN] {
        for body in [
            promote("丙", previous),
            json!({"title":"改名","members":previous}),
            json!({"removeMember":"甲"}),
            json!({"removeMember":"乙"}),
            json!({"members":["甲","丙"]}),
        ] {
            app.request_as(actor, Method::PATCH, &path, body, 403).await;
        }
        app.request_as(actor, Method::DELETE, &path, Value::Null, 403)
            .await;
    }
    app.request_as(OWNER, Method::PATCH, &path, promote("甲", previous), 400)
        .await;
    for body in [json!({"members":["乙","丙"]}), json!({"removeMember":"甲"})] {
        app.request_as(OWNER, Method::PATCH, &path, body, 403).await;
    }
    for (name, key) in [
        ("丙", MEMBER),
        ("丁", ADMIN),
        ("丁", "device"),
        ("丁", "u@example.test"),
        ("戊", MEMBER),
    ] {
        let body = json!({"members":["甲","乙","丙","丁"],"memberKeys":[{"name":name,"key":key}]});
        app.request_as(ADMIN, Method::PATCH, &path, body, 400).await;
    }
    assert_eq!(app.list().await, before);

    app.request_as(
        ADMIN,
        Method::PATCH,
        &path,
        json!({"removeMember":"丙"}),
        200,
    )
    .await;
    let invite = json!({"members":["甲","乙","丁"],"previousMembers":["甲","乙"],"memberKeys":[{"name":"丁","key":MEMBER}]});
    app.request_as(ADMIN, Method::PATCH, &path, invite, 200)
        .await;
    for remove in [json!({"removeMember":"乙"}), json!({"members":["甲","丁"]})] {
        let saved = app
            .request_as(OWNER, Method::PATCH, &path, remove, 200)
            .await;
        assert_eq!(
            saved["project"]["roles"],
            json!({"founder":"甲","admins":[],"accounts":{"甲":OWNER,"丁":MEMBER}})
        );
        let saved = app
            .request_as(
                OWNER,
                Method::PATCH,
                &path,
                json!({"members":["甲","丁","乙"]}),
                200,
            )
            .await;
        assert_eq!(saved["project"]["roles"]["admins"], json!([]));
        app.request_as(
            ADMIN,
            Method::PATCH,
            &path,
            json!({"removeMember":"丁"}),
            403,
        )
        .await;
        let saved = app
            .request_as(
                OWNER,
                Method::PATCH,
                &path,
                promote("乙", &saved["project"]["members"]),
                200,
            )
            .await;
        assert_eq!(saved["project"]["roles"]["admins"], json!(["乙"]));
        assert!(saved["project"]["roles"]["accounts"].get("乙").is_none());
    }
    app.request_as(OWNER, Method::DELETE, &path, Value::Null, 200)
        .await;
}

#[tokio::test]
async fn groups_lock_assignments_and_block_legacy_membership_changes() {
    let app = Fixture::start().await;
    let path = setup(&app).await;
    let groups = format!("{path}/groups");
    let team = json!({"teamName":"海洋","members":["丙","甲"]});
    for actor in [MEMBER, ADMIN] {
        app.request_as(actor, Method::POST, &groups, team.clone(), 403)
            .await;
    }
    let created = app
        .request_as(OWNER, Method::POST, &groups, team, 200)
        .await;
    let id = created["workshop"]["id"].as_str().unwrap();
    let group = format!("{groups}/{id}");
    app.request_as(
        MEMBER,
        Method::PATCH,
        &group,
        json!({"teamName":"新名称","members":["甲","丙"]}),
        200,
    )
    .await;
    for actor in [MEMBER, ADMIN] {
        app.request_as(actor, Method::PATCH, &group, json!({"members":["丙"]}), 403)
            .await;
        app.request_as(
            actor,
            Method::PATCH,
            &group,
            json!({"members":["甲","乙","丙"]}),
            403,
        )
        .await;
        app.request_as(actor, Method::DELETE, &group, Value::Null, 403)
            .await;
    }
    let legacy = app.url(&format!("/api/workshops/{id}"));
    for (members, status) in [("甲, 丙", 200), ("甲", 400)] {
        let response = app
            .client
            .patch(&legacy)
            .json(&json!({"members":members}))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), status);
    }
    assert_eq!(
        app.client.delete(&legacy).send().await.unwrap().status(),
        StatusCode::FORBIDDEN
    );
    assert!(app
        .state
        .store
        .upsert_hydrated_workshop(&json!({"id":id,"members":["甲"]}), None)
        .is_err());
    app.request_as(
        ADMIN,
        Method::PATCH,
        &group,
        json!({"members":["甲"],"previousMembers":["甲","丙"]}),
        200,
    )
    .await;
    app.request_as(
        MEMBER,
        Method::PATCH,
        &group,
        json!({"teamName":"新名称"}),
        403,
    )
    .await;
    let other = app
        .request_as(
            ADMIN,
            Method::POST,
            &groups,
            json!({"teamName":"星空","members":["丙"]}),
            200,
        )
        .await;
    let other = format!("{groups}/{}", other["workshop"]["id"].as_str().unwrap());
    app.request_as(ADMIN, Method::DELETE, &other, Value::Null, 200)
        .await;
    app.request_as(OWNER, Method::DELETE, &group, Value::Null, 200)
        .await;
}

#[tokio::test]
async fn device_founder_is_bound_once_on_explicit_org_assignment() {
    let app = Fixture::start().await;
    let id = app.create(json!({"title":"课程"})).await;
    let path = format!("/{id}");
    let confirm = json!({"founder":"甲","previousMembers":[]});
    let out = app
        .request_as("device", Method::PATCH, &path, confirm, 200)
        .await;
    assert_eq!(out["project"]["members"], json!(["甲"]));
    let org = format!("{path}?orgId=school");
    let assign = json!({"assignUnscoped":true});
    app.request(Method::PATCH, &org, assign.clone(), 403).await;
    let out = app
        .request_as(OWNER, Method::PATCH, &org, assign, 200)
        .await;
    assert_eq!(out["project"]["roles"]["accounts"], json!({"甲":OWNER}));
    let change = json!({"title":"新名称"});
    app.request_as("device", Method::PATCH, &org, change.clone(), 403)
        .await;
    app.request_as(
        OWNER,
        Method::PATCH,
        &format!("{path}?orgId=other"),
        change.clone(),
        404,
    )
    .await;
    app.request_as(OWNER, Method::PATCH, &org, change, 200)
        .await;
}

#[tokio::test]
async fn founder_can_link_an_existing_member_without_promoting_them() {
    let app = Fixture::start().await;
    let list = json!(["甲", "乙"]);
    let id = app.create(json!({"title":"旧项目","members":list})).await;
    let path = format!("/{id}");
    app.request_as(
        OWNER,
        Method::PATCH,
        &path,
        json!({"founder":"甲","previousMembers":list}),
        200,
    )
    .await;
    let link = |name: &str, key: &str| json!({"linkMember":{"name":name,"key":key},"previousMembers":list});
    app.request_as(MEMBER, Method::PATCH, &path, link("乙", MEMBER), 403)
        .await;
    for body in [link("甲", MEMBER), link("丙", MEMBER), link("乙", OWNER)] {
        app.request_as(OWNER, Method::PATCH, &path, body, 400).await;
    }
    let saved = app
        .request_as(OWNER, Method::PATCH, &path, link("乙", MEMBER), 200)
        .await;
    assert_eq!(saved["project"]["roles"]["admins"], json!([]));
    assert_eq!(saved["project"]["roles"]["accounts"]["乙"], MEMBER);
    app.request_as(OWNER, Method::PATCH, &path, link("乙", ADMIN), 400)
        .await;
    app.request_as(MEMBER, Method::PATCH, &path, promote("乙", &list), 403)
        .await;
}
