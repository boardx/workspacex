use super::*;
use reqwest::Method;

struct Fixture {
    state: Arc<AppState>,
    client: reqwest::Client,
    server: tokio::task::JoinHandle<()>,
    cleanup: bool,
}

impl Fixture {
    async fn start() -> Self {
        let dir = std::env::temp_dir().join(format!("aidt-project-{}", Uuid::new_v4()));
        Self::open(dir).await
    }

    async fn open(dir: PathBuf) -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let state = Arc::new(AppState {
            store: Store::with_dirs(
                dir.clone(),
                dir.join("workshops"),
                dir.join("output"),
                dir.join("models"),
            ),
            models: crate::ModelManager::new(),
            port: listener.local_addr().unwrap().port(),
            started_at: std::time::Instant::now(),
        });
        let app = crate::build_app_router(state.clone());
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        Self {
            state,
            client: reqwest::Client::builder().no_proxy().build().unwrap(),
            server,
            cleanup: true,
        }
    }

    async fn restart(&mut self) {
        self.server.abort();
        let mut new = Self::open(self.state.store.root_dir.clone()).await;
        std::mem::swap(&mut self.server, &mut new.server);
        self.state = new.state.clone();
        new.cleanup = false;
    }

    fn url(&self, suffix: &str) -> String {
        format!("http://127.0.0.1:{}{suffix}", self.state.port)
    }

    async fn request(&self, method: Method, suffix: &str, body: Value, expected: u16) -> Value {
        let url = self.url(&format!("/api/local-projects{suffix}"));
        let response = self
            .client
            .request(method, url)
            .json(&body)
            .send()
            .await
            .unwrap();
        let status = response.status().as_u16();
        let value: Value = response.json().await.unwrap();
        assert_eq!(status, expected, "{suffix}: {value}");
        value
    }

    async fn list(&self) -> Value {
        self.request(Method::GET, "", Value::Null, 200).await
    }

    async fn create(&self, body: Value) -> String {
        let out = self.request(Method::POST, "", body, 200).await;
        out["project"]["id"].as_str().unwrap().to_owned()
    }

    async fn cover(&self, url: &Value) -> Vec<u8> {
        let target = self.url(url.as_str().unwrap());
        let response = self.client.get(target).send().await.unwrap();
        assert_eq!(response.status(), 200);
        response.bytes().await.unwrap().to_vec()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        if !self.server.is_finished() {
            self.server.abort();
        }
        if self.cleanup {
            let _ = fs::remove_dir_all(&self.state.store.root_dir);
        }
    }
}

const PROJECT: &str = "data:image/png;base64,YWJj";
const GROUP: &str = "data:image/jpeg;base64,ZGVm";

#[tokio::test]
async fn empty_project_survives_restart_and_never_creates_an_implicit_group() {
    let mut app = Fixture::start().await;
    assert_eq!(
        app.list().await,
        json!({"projects":[],"workshops":[],"active":null})
    );
    app.request(Method::POST, "", json!({"title":"  "}), 400)
        .await;
    let id = app.create(json!({
        "title":"  校园共享空间  ", "tags":["#课堂","课堂","A"], "members":[" Lin Li ","小张","Lin Li"],
        "coverImage":PROJECT
    })).await;
    assert!(app.state.store.list_workshops().is_empty());
    app.restart().await;
    let out = app.list().await;
    assert_eq!(out["workshops"], json!([]));
    assert!(out["active"].is_null());
    let p = &out["projects"][0];
    assert_eq!(p["id"], id);
    assert_eq!(p["title"], "校园共享空间");
    assert_eq!(p["members"], json!(["Lin Li", "小张"]));
    assert_eq!(p["tags"], json!(["课堂", "A"]));
    assert_eq!(app.cover(&p["coverUrl"]).await, b"abc");
    let url = format!("/{id}");
    app.request(
        Method::PATCH,
        &url,
        json!({"members":["X"], "coverImage":"invalid"}),
        400,
    )
    .await;
    assert_eq!(app.list().await, out);
    let changed = app
        .request(
            Method::PATCH,
            &url,
            json!({"tags":[],"members":["X"], "coverImage":""}),
            200,
        )
        .await;
    assert_eq!(changed["project"]["tags"], json!([]));
    assert_eq!(changed["project"]["members"], json!(["X"]));
    assert_eq!(changed["project"]["coverUrl"], "");
    app.request(Method::DELETE, &url, Value::Null, 200).await;
    assert_eq!(app.list().await["projects"], json!([]));
}

#[tokio::test]
async fn project_ownership_member_constraints_and_independent_workshop_data() {
    let mut app = Fixture::start().await;
    let id = app.create(json!({"title":"客户旅程","members":["Mary Jane","乙"],"coverImage":PROJECT,"tags":["A"]})).await;
    let other = app
        .create(json!({"title":"客户旅程","members":["甲"]}))
        .await;
    let url = format!("/{id}/groups");
    app.request(
        Method::POST,
        "/absent/groups",
        json!({"teamName":"一组"}),
        404,
    )
    .await;
    app.request(
        Method::POST,
        &url,
        json!({"teamName":"一组","members":["甲"]}),
        400,
    )
    .await;
    app.request(Method::POST, &url, json!({"teamName":" "}), 400)
        .await;
    let mut first = app
        .request(
            Method::POST,
            &url,
            json!({
                "teamName":"一组", "members":["Mary Jane"], "coverImage":GROUP, "tags":["B"]
            }),
            200,
        )
        .await["workshop"]
        .clone();
    let wid = first["id"].as_str().unwrap().to_owned();
    first["steps"][0]["confirmed"] = json!(true);
    first["artifacts"]["saved"][0] = json!("一组调查成果");
    app.state.store.save_workshop(&mut first).unwrap();
    let out = app
        .request(
            Method::POST,
            &url,
            json!({"teamName":"二组","members":["乙"]}),
            200,
        )
        .await;
    assert_ne!(out["workshop"]["id"], wid);
    assert_eq!(out["workshop"]["members"], "乙");
    assert_eq!(out["workshop"]["title"], "客户旅程");
    assert_eq!(out["workshop"]["steps"][0]["confirmed"], false);
    assert!(out["workshop"]["artifacts"]["saved"][0].is_null());
    let group = out["workshops"]
        .as_array()
        .unwrap()
        .iter()
        .find(|w| w["id"] == wid)
        .unwrap();
    assert_eq!(group["localProjectId"], id);
    assert_eq!(group["tags"], json!(["B"]));
    assert_eq!(group["memberNames"], json!(["Mary Jane"]));
    assert_eq!(app.cover(&group["coverUrl"]).await, b"def");
    let project = out["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == id)
        .unwrap();
    assert_eq!(project["tags"], json!(["A"]));
    assert_eq!(app.cover(&project["coverUrl"]).await, b"abc");

    let cross = format!("/{other}/groups/{wid}");
    app.request(Method::PATCH, &cross, json!({"teamName":"异组"}), 404)
        .await;
    app.request(Method::DELETE, &cross, Value::Null, 404).await;
    app.request(Method::DELETE, &format!("/{id}"), Value::Null, 409)
        .await;
    let removal = app
        .request(
            Method::PATCH,
            &format!("/{id}"),
            json!({"members":["乙"]}),
            409,
        )
        .await;
    assert!(removal["error"].as_str().unwrap().contains("Mary Jane"));
    let group_url = format!("{url}/{wid}");
    app.request(Method::PATCH, &group_url, json!({"members":["甲"]}), 400)
        .await;
    app.request(
        Method::PATCH,
        &group_url,
        json!({"teamName":"研究组","members":[],"tags":[],"coverImage":""}),
        200,
    )
    .await;
    app.request(
        Method::PATCH,
        &format!("/{id}"),
        json!({"members":["乙"],"title":"新名称"}),
        200,
    )
    .await;
    app.restart().await;
    let reopened = app.state.store.load_workshop(&wid).unwrap();
    assert_eq!(reopened["title"], "新名称");
    assert_eq!(reopened["teamName"], "研究组");
    assert_eq!(reopened["steps"][0]["confirmed"], true);
    assert_eq!(reopened["artifacts"]["saved"][0], "一组调查成果");
    assert_eq!(reopened["members"], "");
    assert_eq!(reopened["tags"], json!([]));
    assert_eq!(reopened["coverVersion"], "");
    assert_eq!(app.list().await["active"]["id"], wid);
    let refused = app
        .client
        .patch(app.url(&format!("/api/workshops/{wid}")))
        .json(&json!({"members":"甲"}))
        .send()
        .await
        .unwrap();
    assert_eq!(refused.status(), StatusCode::BAD_REQUEST);
    assert_eq!(
        app.state
            .store
            .upsert_hydrated_workshop(&json!({"id":wid,"members":["甲"]}), None)
            .unwrap_err()
            .0,
        StatusCode::BAD_REQUEST
    );
    let hydrated = app
        .state
        .store
        .upsert_hydrated_workshop(&json!({"id":wid,"localProjectId":other}), None)
        .unwrap();
    assert_eq!(hydrated["localProjectId"], id);
    let untrusted = app
        .state
        .store
        .upsert_hydrated_workshop(&json!({"id":"remote","localProjectId":other}), None)
        .unwrap();
    assert!(untrusted.get("localProjectId").is_none());
}

#[tokio::test]
async fn legacy_workshops_keep_progress_and_project_cover_survives_group_deletion() {
    let mut app = Fixture::start().await;
    let store = &app.state.store;
    let mut original = store.create_empty_workshop("同名项目", "第一组", "张三、李四, John Doe");
    let wid = original["id"].as_str().unwrap().to_owned();
    original["steps"][2]["confirmed"] = json!(true);
    original["tags"] = json!(["课题"]);
    original["coverVersion"] = json!(store.save_cover_data_url(&wid, PROJECT).unwrap());
    store.save_workshop(&mut original).unwrap();
    store
        .save_workshop(&mut store.create_empty_workshop("同名项目", "第二组", ""))
        .unwrap();
    let list = app.list().await;
    assert_eq!(list["projects"].as_array().unwrap().len(), 2);
    assert!(!directory(store).exists());
    assert_eq!(store.load_workshop(&wid).unwrap(), original);
    let p = list["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["members"].as_array().unwrap().len() == 3)
        .unwrap();
    assert_eq!(p["members"], json!(["张三", "李四", "John Doe"]));
    let url = format!("/{}/groups/{wid}", p["id"].as_str().unwrap());
    let edit = app
        .request(Method::PATCH, &url, json!({"coverImage":GROUP}), 200)
        .await;
    assert_eq!(edit["workshop"]["steps"][2]["confirmed"], true);
    app.request(Method::DELETE, &url, Value::Null, 200).await;
    app.restart().await;
    let out = app.list().await;
    assert_eq!(out["workshops"].as_array().unwrap().len(), 1);
    let parent = out["projects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["id"] == p["id"])
        .unwrap();
    assert_eq!(app.cover(&parent["coverUrl"]).await, b"abc");
    assert_eq!(parent["tags"], json!(["课题"]));
}

#[tokio::test]
async fn sqlite_import_accepts_only_project_ids_and_never_overwrites_edits() {
    let mut app = Fixture::start().await;
    for bad in [
        json!(null),
        json!(""),
        json!("proj-abc"),
        json!("proj-0123456789ABCDEF0123456789ABCDEF"),
        json!("proj-0123456789abcdef0123456789abcdeg"),
        json!("legacy-0123456789abcdef0123456789abcdef"),
        json!("../proj-0123456789abcdef0123456789abcdef"),
    ] {
        app.request(
            Method::POST,
            "",
            json!({"importId":bad,"title":"非法导入"}),
            400,
        )
        .await;
    }
    assert_eq!(app.list().await["projects"], json!([]));
    let id = "proj-0123456789abcdef0123456789abcdef";
    let source = json!({"importId":id,"title":"旧项目","members":["张三"],"tags":["旧标签"]});
    assert_eq!(app.create(source.clone()).await, id);
    let edited = app.request(Method::PATCH, &format!("/{id}"),
        json!({"title":"新名称","members":["张三","王五"],"tags":["新标签"],"coverImage":PROJECT}), 200).await;
    app.restart().await;
    let retry = app.request(Method::POST, "", source, 200).await;
    assert_eq!(retry, edited);
    assert_eq!(retry["projects"].as_array().unwrap().len(), 1);
    assert_eq!(retry["workshops"], json!([]));
    assert_eq!(app.cover(&retry["project"]["coverUrl"]).await, b"abc");
}

#[tokio::test]
async fn sync_inventory_is_read_only_and_legacy_list_still_creates_a_default() {
    let app = Fixture::start().await;
    let fixture = &app;
    let read = |suffix: &'static str| async move {
        fixture
            .client
            .get(fixture.url(suffix))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()
    };
    let inventory = "/api/workshops?createDefault=false";
    assert_eq!(read(inventory).await, json!({"workshops":[],"active":null}));
    assert!(app.state.store.list_workshops().is_empty());
    let default = read("/api/workshops").await;
    assert!(default["active"]["id"].is_string());
    assert_eq!(default["workshops"].as_array().unwrap().len(), 1);
    assert_eq!(read(inventory).await, default);
}

#[tokio::test]
async fn failed_json_writes_restore_covers_and_failed_delete_keeps_group_assets() {
    let app = Fixture::start().await;
    let store = &app.state.store;
    let mut project = Project::new("project-rollback".into());
    let mut group = store.create_empty_workshop("项目", "小组", "");
    let wid = group["id"].as_str().unwrap().to_owned();
    // A directory at each JSON target reliably rejects the final rename,
    // including under privileged CI users and on Windows.
    fs::create_dir_all(project.path(store)).unwrap();
    fs::create_dir(store.data_dir.join(format!("{wid}.json"))).unwrap();
    let image = "data:image/png;base64,ZGVm";
    assert!(project.save(store, Some(image)).is_err());
    assert!(save_workshop(store, &mut group, Some(image)).is_err());
    assert!(store.find_cover(&project.id).is_none());
    assert!(store.find_cover(&wid).is_none());
    for id in [&project.id, &wid] {
        store.save_cover_data_url(id, PROJECT).unwrap();
    }
    let asset = store.data_dir.join(&wid).join("recording.webm");
    fs::create_dir_all(asset.parent().unwrap()).unwrap();
    fs::write(&asset, b"recording").unwrap();
    for change in [image, GROUP, ""] {
        assert!(project.save(store, Some(change)).is_err());
        assert!(save_workshop(store, &mut group, Some(change)).is_err());
        for id in [&project.id, &wid] {
            let (path, mime) = store.find_cover(id).unwrap();
            assert_eq!(mime, "image/png");
            assert_eq!(fs::read(path).unwrap(), b"abc");
        }
        assert_eq!(fs::read_dir(store.covers_dir()).unwrap().count(), 2);
    }
    assert!(store.delete_workshop(&wid).is_err());
    assert_eq!(fs::read(asset).unwrap(), b"recording");
    assert_eq!(fs::read(store.find_cover(&wid).unwrap().0).unwrap(), b"abc");
}

#[tokio::test]
async fn legacy_chinese_spaces_are_split_but_selected_names_and_group_language_survive() {
    let mut app = Fixture::start().await;
    let store = &app.state.store;
    let mut ws = store.create_empty_workshop("旧项目", "第一组", "张三 李四");
    store.save_workshop(&mut ws).unwrap();
    let data = app.list().await;
    let pid = data["projects"][0]["id"].as_str().unwrap();
    assert_eq!(data["projects"][0]["members"], json!(["张三", "李四"]));
    assert_eq!(data["workshops"][0]["memberNames"], json!(["张三", "李四"]));
    let url = format!("/{pid}");
    app.request(Method::PATCH, &url, json!({"members":["张三"]}), 409)
        .await;
    let names = json!(["张三", "李四", "John Lee", "陈 一"]);
    app.request(Method::PATCH, &url, json!({"members":names}), 200)
        .await;
    let created = app
        .request(
            Method::POST,
            &format!("{url}/groups"),
            json!({
                "teamName":"Second group","engine":{"lang":"en"},"members":["陈 一"]
            }),
            200,
        )
        .await;
    let id = created["workshop"]["id"].as_str().unwrap();
    app.restart().await;
    assert_eq!(
        app.state.store.load_workshop(id).unwrap()["engine"]["lang"],
        "en"
    );
    let data = app.list().await;
    let group = data["workshops"]
        .as_array()
        .unwrap()
        .iter()
        .find(|w| w["id"] == id)
        .unwrap();
    assert_eq!(group["memberNames"], json!(["陈 一"]));
    app.request(
        Method::PATCH,
        &url,
        json!({"members":["李四","陈 一"]}),
        409,
    )
    .await;
}

#[tokio::test]
async fn corrupt_records_are_isolated_and_cannot_be_overwritten_or_deleted() {
    let app = Fixture::start().await;
    let store = &app.state.store;
    let pid = app.create(json!({"title":"正常项目"})).await;
    let broken = "proj-0123456789abcdef0123456789abcdef";
    let file = directory(store).join(format!("{broken}.json"));
    fs::write(&file, b"{bad json").unwrap();
    let mut group = store.create_empty_workshop("保留资料", "A", "");
    group["localProjectId"] = json!(broken);
    store.save_workshop(&mut group).unwrap();
    fs::write(store.data_dir.join("no-id.json"), b"{}").unwrap();
    fs::write(store.data_dir.join("invalid.json"), b"broken").unwrap();
    let data = app.list().await;
    assert_eq!(data["skippedCount"], 4);
    assert_eq!(data["projects"].as_array().unwrap().len(), 1);
    assert_eq!(data["projects"][0]["id"], pid);
    assert_eq!(data["workshops"], json!([]));
    app.request(
        Method::PATCH,
        &format!("/{pid}"),
        json!({"title":"仍可操作"}),
        200,
    )
    .await;
    app.request(
        Method::POST,
        "",
        json!({"title":"禁止覆盖","importId":broken}),
        409,
    )
    .await;
    app.request(Method::DELETE, &format!("/{broken}"), Value::Null, 404)
        .await;
    app.request(Method::DELETE, &format!("/{pid}"), Value::Null, 409)
        .await;
    assert_eq!(fs::read(file).unwrap(), b"{bad json");
    assert_eq!(
        store.load_workshop(group["id"].as_str().unwrap()).unwrap(),
        group
    );
}

#[tokio::test]
async fn course_tag_round_trips_separately_from_legacy_tags_and_uses_web_limits() {
    let mut app = Fixture::start().await;
    for invalid in [
        json!("错\n误"),
        json!("课".repeat(38)),
        json!("📚".repeat(19)),
        json!(true),
    ] {
        app.request(
            Method::POST,
            "",
            json!({"title":"课题", "courseTag":invalid}),
            400,
        )
        .await;
    }
    let course = "课".repeat(37);
    let id = app
        .create(json!({"title":"校园","courseTag":format!(" {course} "), "tags":["旧标签"]}))
        .await;
    let tags: Vec<_> = (0..10)
        .map(|n| format!("{}{}", "研".repeat(31), n))
        .collect();
    app.request(
        Method::POST,
        &format!("/{id}/groups"),
        json!({"teamName":"原型","tags":tags}),
        200,
    )
    .await;
    app.restart().await;
    let out = app.list().await;
    assert_eq!(out["projects"][0]["courseTag"], course);
    assert_eq!(out["workshops"][0]["tags"], json!(tags));
    let cleared = app
        .request(
            Method::PATCH,
            &format!("/{id}"),
            json!({"courseTag":""}),
            200,
        )
        .await;
    assert!(cleared["project"].get("courseTag").is_none());
    assert_eq!(cleared["project"]["tags"], json!(["旧标签"]));
}

#[tokio::test]
async fn project_member_management_rejects_stale_lists_and_removes_group_assignment_on_confirmation(
) {
    let mut app = Fixture::start().await;
    let roster = json!(["林晓", "李明", "Mary Jones"]);
    let id = app.create(json!({"title":"校园","members":roster})).await;
    let path = format!("/{id}");
    let url = format!("{path}/groups");
    let group = app
        .request(
            Method::POST,
            &url,
            json!({"teamName":"A","members":["林晓", "Mary Jones"]}),
            200,
        )
        .await;
    let gid = group["workshop"]["id"].as_str().unwrap();
    let mut ws = app.state.store.load_workshop(gid).unwrap();
    ws["steps"][1]["liveTranscript"] = json!("访谈记录");
    app.state.store.save_workshop(&mut ws).unwrap();
    app.request(
        Method::POST,
        &url,
        json!({"teamName":"B","members":["林晓"]}),
        409,
    )
    .await;
    let second = app
        .request(Method::POST, &url, json!({"teamName":"B"}), 200)
        .await;
    let bid = second["workshop"]["id"].as_str().unwrap();
    app.request(
        Method::PATCH,
        &format!("{url}/{bid}"),
        json!({"members":["Mary Jones"]}),
        409,
    )
    .await;
    let legacy = app
        .client
        .patch(app.url(&format!("/api/workshops/{bid}")))
        .json(&json!({"members":"Mary Jones"}))
        .send()
        .await
        .unwrap();
    assert_eq!(legacy.status(), StatusCode::BAD_REQUEST);
    app.request(
        Method::PATCH,
        &format!("{url}/{gid}"),
        json!({"members":["李明"], "previousMembers":[]}),
        409,
    )
    .await;
    app.request(
        Method::PATCH,
        &path,
        json!({"members":["李明"],"previousMembers":[]}),
        409,
    )
    .await;
    app.request(
        Method::PATCH,
        &path,
        json!({"removeMember":"林晓","previousMembers":[]}),
        409,
    )
    .await;
    app.request(
        Method::PATCH,
        &path,
        json!({"removeMember":"林晓","previousMembers":roster}),
        200,
    )
    .await;
    app.restart().await;
    assert_eq!(
        app.list().await["projects"][0]["members"],
        json!(["李明", "Mary Jones"])
    );
    let saved = app.state.store.load_workshop(gid).unwrap();
    assert_eq!(saved["members"], "Mary Jones");
    assert_eq!(saved["steps"][1]["liveTranscript"], "访谈记录");
}

#[tokio::test]
async fn optional_group_fields_survive_member_assignment_and_can_be_cleared() {
    let mut app = Fixture::start().await;
    let id = app.create(json!({"title":"校园","members":["陈晨"]})).await;
    let groups = format!("/{id}/groups");
    let details = json!({"description":"观察读者","task":"访谈","scenario":"自习室"});
    let saved = app
        .request(
            Method::POST,
            &groups,
            json!({"teamName":"甲","localGroupDetails":details}),
            200,
        )
        .await;
    let gid = saved["workshop"]["id"].as_str().unwrap();
    let group = format!("{groups}/{gid}");
    app.request(
        Method::PATCH,
        &group,
        json!({"localGroupDetails":{"task":"长".repeat(501)}}),
        400,
    )
    .await;
    app.request(Method::PATCH, &group, json!({"members":["陈晨"]}), 200)
        .await;
    app.restart().await;
    assert_eq!(
        app.list().await["workshops"][0]["localGroupDetails"],
        details
    );
    let cleared = app
        .request(Method::PATCH, &group, json!({"localGroupDetails":{}}), 200)
        .await;
    assert_eq!(cleared["workshops"][0]["localGroupDetails"], json!({}));
    assert_eq!(cleared["workshop"]["steps"], saved["workshop"]["steps"]);
}
