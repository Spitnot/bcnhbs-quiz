const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "quiz-data.json");
const PUBLIC_DIR = path.join(__dirname, "public");

const DEFAULT_DATA = {
  config: null,
  state: { phase: "lobby", blockIdx: 0, qIdx: 0, deadline: null, running: false, timeLeftMs: null, revealed: false },
  players: {}
};

function loadData(){
  try{
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  }catch(e){
    return JSON.parse(JSON.stringify(DEFAULT_DATA));
  }
}
function saveData(data){
  fs.writeFileSync(DATA_FILE, JSON.stringify(data));
}

let data = loadData();

function sendJson(res, status, obj){
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(body);
}

function readBody(req){
  return new Promise((resolve, reject)=>{
    let chunks = "";
    req.on("data", c => { chunks += c; });
    req.on("end", () => {
      if(!chunks){ resolve(null); return; }
      try{ resolve(JSON.parse(chunks)); }
      catch(e){ reject(e); }
    });
    req.on("error", reject);
  });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp"
};

const UPLOADS_DIR = path.join(PUBLIC_DIR, "uploads");
if(!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

function serveStatic(req, res, filePath){
  fs.readFile(filePath, (err, content) => {
    if(err){
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("No encontrado: " + filePath);
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const pathname = url.pathname;

  if(req.method === "OPTIONS"){
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    res.end();
    return;
  }

  if(pathname === "/api/upload" && req.method === "POST"){
    try{
      const body = await readBody(req);
      const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(body.dataUrl || "");
      if(!match){ sendJson(res, 400, { error: "dataUrl invalido" }); return; }
      const mime = match[1];
      const buffer = Buffer.from(match[2], "base64");
      const extMap = { "image/png":".png", "image/jpeg":".jpg", "image/gif":".gif", "image/webp":".webp" };
      const ext = extMap[mime] || ".png";
      const safeName = (body.filename || "img").replace(/[^a-zA-Z0-9.-]/g, "_").replace(/\.[^.]+$/, "");
      const finalName = Date.now() + "-" + safeName + ext;
      fs.writeFileSync(path.join(UPLOADS_DIR, finalName), buffer);
      sendJson(res, 200, { url: "/uploads/" + finalName });
    }catch(e){
      sendJson(res, 400, { error: "No se pudo guardar la imagen" });
    }
    return;
  }

  if(pathname.startsWith("/uploads/")){
    const filename = pathname.replace("/uploads/", "");
    if(filename.includes("..")){ res.writeHead(400); res.end(); return; }
    serveStatic(req, res, path.join(UPLOADS_DIR, filename));
    return;
  }

  if(pathname === "/" || pathname === "/presenter"){
    serveStatic(req, res, path.join(PUBLIC_DIR, "presenter.html"));
    return;
  }
  if(pathname === "/responder"){
    serveStatic(req, res, path.join(PUBLIC_DIR, "responder.html"));
    return;
  }

  if(pathname === "/api/config"){
    if(req.method === "GET"){ sendJson(res, 200, { config: data.config }); return; }
    if(req.method === "PUT"){
      try{
        const body = await readBody(req);
        data.config = body;
        saveData(data);
        sendJson(res, 200, { ok: true });
      }catch(e){ sendJson(res, 400, { error: "JSON invalido" }); }
      return;
    }
  }

  if(pathname === "/api/state"){
    if(req.method === "GET"){ sendJson(res, 200, { state: data.state }); return; }
    if(req.method === "PUT"){
      try{
        const body = await readBody(req);
        data.state = body;
        saveData(data);
        sendJson(res, 200, { ok: true });
      }catch(e){ sendJson(res, 400, { error: "JSON invalido" }); }
      return;
    }
  }

  if(pathname === "/api/players"){
    if(req.method === "GET"){
      sendJson(res, 200, { players: Object.values(data.players) });
      return;
    }
  }

  const playerMatch = pathname.match(/^\/api\/players\/([a-zA-Z0-9-]+)$/);
  if(playerMatch){
    const slug = playerMatch[1];
    if(req.method === "GET"){
      sendJson(res, 200, { player: data.players[slug] || null });
      return;
    }
    if(req.method === "PUT"){
      try{
        const body = await readBody(req);
        data.players[slug] = body;
        saveData(data);
        sendJson(res, 200, { ok: true });
      }catch(e){ sendJson(res, 400, { error: "JSON invalido" }); }
      return;
    }
  }

  if(pathname === "/api/reset" && req.method === "POST"){
    data = JSON.parse(JSON.stringify(DEFAULT_DATA));
    saveData(data);
    sendJson(res, 200, { ok: true });
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("No encontrado");
});

function getLocalIp(){
  const nets = os.networkInterfaces();
  for(const name of Object.keys(nets)){
    for(const net of nets[name]){
      if(net.family === "IPv4" && !net.internal){
        return net.address;
      }
    }
  }
  return "localhost";
}

server.listen(PORT, () => {
  const ip = getLocalIp();
  console.log("");
  console.log("Pub quiz BCNHBS Summer Camp arrancado.");
  console.log("");
  if(process.env.PORT){
    console.log("Desplegado en un servidor remoto (Coolify/VPS).");
    console.log("Usa el dominio publico que te haya asignado: https://tu-dominio/presenter y /responder");
  } else {
    console.log("Presentador (en tu portatil, para proyectar):");
    console.log("  http://localhost:" + PORT + "/presenter");
    console.log("");
    console.log("Respondedor (para que los moviles se conecten por WiFi):");
    console.log("  http://" + ip + ":" + PORT + "/responder");
    console.log("");
    console.log("Los moviles deben estar en la MISMA red WiFi que este portatil.");
    console.log("Si el bar no tiene WiFi, crea un punto de acceso personal desde tu movil");
    console.log("y conecta el portatil a el; luego usa la IP que te de esa red.");
  }
  console.log("");
});
