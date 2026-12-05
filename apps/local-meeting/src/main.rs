use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, State,
    },
    http::{header, HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::get,
    Router,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, VecDeque},
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering::Relaxed},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tokio::{net::TcpListener, sync::broadcast, time};

const SEATS: u8 = 10;
const MAX_AUDIO: usize = 256;
const MAX_STROKES: usize = 160;
const MAX_CHAT: usize = 80;

#[derive(Clone, Serialize)]
struct Person {
    seat: u8,
    name: String,
    raised: bool,
    hand_order: Option<u64>,
    model: [u8; 3],
}

#[derive(Clone, Serialize)]
struct Chat {
    seat: u8,
    name: String,
    body: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct Stroke {
    points: Vec<[u16; 2]>,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Event {
    Welcome {
        seat: u8,
        people: Vec<Person>,
        chat: VecDeque<Chat>,
        strokes: VecDeque<Stroke>,
        space: u8,
    },
    People {
        people: Vec<Person>,
    },
    Chat {
        chat: Chat,
    },
    Stroke {
        stroke: Stroke,
    },
    TrimBoard,
    Space {
        space: u8,
    },
    Pose {
        seat: u8,
        pose: [i8; 5],
    },
    Error {
        message: &'static str,
    },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Command {
    Join {
        name: String,
        #[serde(default)]
        model: [u8; 3],
        #[serde(default)]
        space: u8,
    },
    Space {
        space: u8,
    },
    Raise {
        raised: bool,
    },
    Chat {
        body: String,
    },
    Stroke {
        points: Vec<[u16; 2]>,
    },
    Pose {
        pose: [i8; 5],
    },
}

#[derive(Clone)]
enum Delivery {
    Text(String),
    Audio {
        sender: u8,
        packet: axum::body::Bytes,
    },
}

#[derive(Default)]
struct Room {
    people: BTreeMap<u8, Person>,
    chat: VecDeque<Chat>,
    strokes: VecDeque<Stroke>,
    hand_sequence: u64,
    space: u8,
}

#[derive(Default)]
struct Metrics {
    audio_in_packets: AtomicU64,
    audio_in_bytes: AtomicU64,
    audio_out_packets: AtomicU64,
    audio_out_bytes: AtomicU64,
    room_out_bytes: AtomicU64,
}

struct Meeting {
    room: Mutex<Room>,
    events: broadcast::Sender<Delivery>,
    metrics: Metrics,
    pose_assets: PathBuf,
}

impl Meeting {
    fn broadcast(&self, event: Event) {
        let _ = self.events.send(Delivery::Text(encode(event)));
    }
}

fn encode(event: Event) -> String {
    serde_json::to_string(&event).expect("serializable room event")
}

async fn socket(
    State(meeting): State<Arc<Meeting>>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok());
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    let origin_host = origin.and_then(|origin| {
        origin
            .strip_prefix("http://")
            .or_else(|| origin.strip_prefix("https://"))
    });
    if origin_host.is_none() || origin_host != host {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_frame_size(16_384)
        .max_message_size(16_384)
        .write_buffer_size(0)
        .max_write_buffer_size(128 * 1024)
        .on_upgrade(move |socket| session(socket, meeting))
        .into_response()
}

async fn session(mut socket: WebSocket, meeting: Arc<Meeting>) {
    let Ok(Some(Ok(Message::Text(text)))) =
        time::timeout(Duration::from_secs(8), socket.recv()).await
    else {
        return;
    };
    let Ok(Command::Join { name, model, space }) = serde_json::from_str(&text) else {
        return;
    };
    let name: String = name
        .trim()
        .chars()
        .filter(|ch| !ch.is_control())
        .take(24)
        .collect();
    if name.is_empty() {
        let _ = socket
            .send(Message::Text(
                encode(Event::Error {
                    message: "请输入名字",
                })
                .into(),
            ))
            .await;
        return;
    }
    let joined = {
        let mut room = meeting.room.lock().expect("room state");
        (0..SEATS)
            .find(|seat| !room.people.contains_key(seat))
            .map(|seat| {
                if room.people.is_empty() {
                    room.space = space.min(9);
                }
                room.people.insert(
                    seat,
                    Person {
                        seat,
                        name,
                        raised: false,
                        hand_order: None,
                        model: [model[0].min(5), model[1].min(3), model[2].min(2)],
                    },
                );
                let people: Vec<_> = room.people.values().cloned().collect();
                let welcome = Event::Welcome {
                    seat,
                    people: people.clone(),
                    chat: room.chat.clone(),
                    strokes: room.strokes.clone(),
                    space: room.space,
                };
                meeting.broadcast(Event::People { people });
                (seat, welcome, meeting.events.subscribe())
            })
    };
    let Some((seat, welcome, mut events)) = joined else {
        let _ = socket
            .send(Message::Text(
                encode(Event::Error {
                    message: "会议已满",
                })
                .into(),
            ))
            .await;
        return;
    };
    if send(&mut socket, &meeting, Delivery::Text(encode(welcome)), seat).await {
        let mut budget = (Instant::now(), 0, 0);
        loop {
            tokio::select! {
                result = events.recv() => {
                    let Ok(delivery) = result else { break };
                    if !send(&mut socket, &meeting, delivery, seat).await { break }
                }
                result = socket.recv() => {
                    let Some(Ok(message)) = result else { break };
                    if budget.0.elapsed() >= Duration::from_secs(1) {
                        budget = (Instant::now(), 0, 0);
                    }
                    match message {
                        Message::Text(value) if budget.1 < 25 => {
                            budget.1 += 1;
                            command(&meeting, seat, &value);
                        }
                        Message::Binary(value) if budget.2 < 60 && !value.is_empty() && value.len() <= MAX_AUDIO => {
                            budget.2 += 1;
                            meeting.metrics.audio_in_packets.fetch_add(1, Relaxed);
                            meeting.metrics.audio_in_bytes.fetch_add(value.len() as u64, Relaxed);
                            let _ = meeting.events.send(Delivery::Audio { sender: seat, packet: value });
                        }
                        Message::Close(_) => break,
                        _ => {}
                    }
                }
            }
        }
    }
    let mut room = meeting.room.lock().expect("room state");
    room.people.remove(&seat);
    meeting.broadcast(Event::People {
        people: room.people.values().cloned().collect(),
    });
}

async fn send(socket: &mut WebSocket, meeting: &Meeting, delivery: Delivery, seat: u8) -> bool {
    let (message, bytes, audio) = match delivery {
        Delivery::Text(text) => {
            let bytes = text.len();
            (Message::Text(text.into()), bytes, false)
        }
        Delivery::Audio { sender, packet } => {
            if sender == seat {
                return true;
            }
            let mut wire = Vec::with_capacity(packet.len() + 1);
            wire.push(sender);
            wire.extend_from_slice(&packet);
            let bytes = wire.len();
            (Message::Binary(wire.into()), bytes, true)
        }
    };
    if !matches!(
        time::timeout(Duration::from_secs(2), socket.send(message)).await,
        Ok(Ok(()))
    ) {
        return false;
    }
    if audio {
        meeting.metrics.audio_out_packets.fetch_add(1, Relaxed);
        meeting
            .metrics
            .audio_out_bytes
            .fetch_add(bytes as u64, Relaxed);
    } else {
        meeting
            .metrics
            .room_out_bytes
            .fetch_add(bytes as u64, Relaxed);
    }
    true
}

fn command(meeting: &Meeting, seat: u8, text: &str) {
    let Ok(command) = serde_json::from_str(text) else {
        return;
    };
    let mut room = meeting.room.lock().expect("room state");
    let event = match command {
        Command::Raise { raised } => {
            let previous = room.people.get(&seat).and_then(|person| person.hand_order);
            let order = match (raised, previous) {
                (false, _) => None,
                (true, Some(order)) => Some(order),
                (true, None) => {
                    room.hand_sequence += 1;
                    Some(room.hand_sequence)
                }
            };
            if let Some(person) = room.people.get_mut(&seat) {
                person.raised = raised;
                person.hand_order = order;
            }
            Event::People {
                people: room.people.values().cloned().collect(),
            }
        }
        Command::Chat { body } => {
            let body = body.trim();
            if body.is_empty() || body.chars().count() > 280 {
                return;
            }
            let Some(person) = room.people.get(&seat) else {
                return;
            };
            let chat = Chat {
                seat,
                name: person.name.clone(),
                body: body.into(),
            };
            room.chat.push_back(chat.clone());
            if room.chat.len() > MAX_CHAT {
                room.chat.pop_front();
            }
            Event::Chat { chat }
        }
        Command::Stroke { points } => {
            if points.len() < 2
                || points.len() > 160
                || points.iter().flatten().any(|point| *point > 1000)
            {
                return;
            }
            let stroke = Stroke { points };
            if room.strokes.len() == MAX_STROKES {
                room.strokes.pop_front();
                meeting.broadcast(Event::TrimBoard);
            }
            room.strokes.push_back(stroke.clone());
            Event::Stroke { stroke }
        }
        Command::Pose { pose } => Event::Pose { seat, pose },
        Command::Space { space } => {
            if space >= 10 {
                return;
            }
            room.space = space;
            Event::Space { space }
        }
        Command::Join { .. } => return,
    };
    meeting.broadcast(event);
}

const POSE_FILES: &[&str] = &[
    "vision_bundle.mjs",
    "vision_wasm_internal.js",
    "vision_wasm_internal.wasm",
    "vision_wasm_nosimd_internal.js",
    "vision_wasm_nosimd_internal.wasm",
    "face_landmarker.task",
];

async fn pose_asset(State(meeting): State<Arc<Meeting>>, Path(name): Path<String>) -> Response {
    if name == "status" {
        let ready = POSE_FILES
            .iter()
            .all(|file| meeting.pose_assets.join(file).is_file());
        return if ready {
            StatusCode::NO_CONTENT
        } else {
            StatusCode::NOT_FOUND
        }
        .into_response();
    }
    if !POSE_FILES.contains(&name.as_str()) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let Ok(bytes) = tokio::fs::read(meeting.pose_assets.join(&name)).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let kind = match name.rsplit('.').next() {
        Some("wasm") => "application/wasm",
        Some("mjs" | "js") => "text/javascript",
        _ => "application/octet-stream",
    };
    ([(header::CONTENT_TYPE, kind)], bytes).into_response()
}

async fn metrics(State(meeting): State<Arc<Meeting>>) -> axum::Json<serde_json::Value> {
    let metrics = &meeting.metrics;
    axum::Json(serde_json::json!({
        "participants": meeting.room.lock().expect("room state").people.len(),
        "audioInPackets": metrics.audio_in_packets.load(Relaxed),
        "audioInBytes": metrics.audio_in_bytes.load(Relaxed),
        "audioOutPackets": metrics.audio_out_packets.load(Relaxed),
        "audioOutBytes": metrics.audio_out_bytes.load(Relaxed),
        "roomOutBytes": metrics.room_out_bytes.load(Relaxed)
    }))
}

fn asset(kind: &'static str, content: &'static str) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, kind)], content)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port = std::env::var("WSX_MEETING_PORT")
        .unwrap_or_else(|_| "3335".into())
        .parse::<u16>()?;
    let meeting = Arc::new(Meeting {
        room: Mutex::new(Room::default()),
        events: broadcast::channel(512).0,
        metrics: Metrics::default(),
        pose_assets: std::env::var_os("WSX_MEETING_POSE_ASSETS")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("pose-assets")),
    });
    let app = Router::new()
        .route(
            "/",
            get(|| async { Html(include_str!("../web/index.html")) }),
        )
        .route(
            "/room.css",
            get(|| async { asset("text/css", include_str!("../web/room.css")) }),
        )
        .route(
            "/room.js",
            get(|| async { asset("text/javascript", include_str!("../web/room.js")) }),
        )
        .route(
            "/voice.js",
            get(|| async { asset("text/javascript", include_str!("../web/voice.js")) }),
        )
        .route(
            "/mic.js",
            get(|| async { asset("text/javascript", include_str!("../web/mic.js")) }),
        )
        .route(
            "/pose.js",
            get(|| async { asset("text/javascript", include_str!("../web/pose.js")) }),
        )
        .route(
            "/space.js",
            get(|| async { asset("text/javascript", include_str!("../web/space.js")) }),
        )
        .route(
            "/space.wasm",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "application/wasm")],
                    include_bytes!(concat!(env!("OUT_DIR"), "/space.wasm")).as_slice(),
                )
            }),
        )
        .route("/pose-assets/{name}", get(pose_asset))
        .route("/health", get(|| async { StatusCode::NO_CONTENT }))
        .route("/metrics", get(metrics))
        .route("/session", get(socket))
        .with_state(meeting);
    let listener = TcpListener::bind(("127.0.0.1", port)).await?;
    println!(
        "WorkspaceX Local · 三维工作空间 http://{}",
        listener.local_addr()?
    );
    axum::serve(listener, app).await?;
    Ok(())
}
