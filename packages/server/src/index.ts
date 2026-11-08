import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from "@kazoo/engine";
import { RoomManager, type Session } from "./rooms.js";

const PORT = Number(process.env.PORT ?? 8787);
const rooms = new RoomManager();

const http = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, protocol: PROTOCOL_VERSION }));
    return;
  }
  res.writeHead(404).end();
});

const wss = new WebSocketServer({ server: http, maxPayload: 16 * 1024 });

wss.on("connection", (ws) => {
  let session: Session | null = null;
  const send = (m: ServerMessage) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };

  ws.on("message", (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return send({ t: "error", message: "Bad JSON" });
    }
    if (msg.t === "ping") return send({ t: "pong" });

    if (!session) {
      if (msg.t !== "hello") return send({ t: "error", message: "Say hello first" });
      if (msg.v !== PROTOCOL_VERSION) {
        send({ t: "error", message: "Please update the app to keep playing" });
        return ws.close();
      }
      session = rooms.connect(String(msg.name ?? ""), send, msg.resumeToken);
      return;
    }

    try {
      switch (msg.t) {
        case "createRoom":
          return rooms.createRoom(session);
        case "joinRoom":
          return rooms.joinRoom(session, String(msg.code ?? ""));
        case "leaveRoom":
          return rooms.leave(session);
        case "startGame":
          return rooms.startGame(session, msg.config);
        case "action":
          return rooms.action(session, msg.action);
        default:
          return send({ t: "error", message: "Unknown message" });
      }
    } catch (e) {
      console.error(e);
      send({ t: "error", message: "Server error" });
    }
  });

  ws.on("close", () => {
    if (session) rooms.disconnect(session);
  });
});

http.listen(PORT, () => console.log(`Kazoo server listening on :${PORT}`));
