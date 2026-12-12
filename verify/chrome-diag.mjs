import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const exe = process.env.BROWSER_EXE || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const dir = path.resolve("D:/USERfeedback/12-22/82344/A/attempt-4/temp", `chrome-diag-${process.pid}-${Date.now()}`);
fs.mkdirSync(dir, { recursive: true });
console.log("user-data-dir:", dir);

const mode = process.argv[2] || "new";
const args = [
  mode === "old" ? "--headless=old" : "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-extensions",
  "--no-sandbox",
  "--remote-debugging-port=9622",
  "--remote-allow-origins=*",
  `--user-data-dir=${dir}`,
  "about:blank",
];
console.log("args:", args.join(" "));
const c = spawn(exe, args, { stdio: ["ignore", "pipe", "pipe"] });
console.log("pid", c.pid);
c.stdout.on("data", (d) => console.log("[out]", d.toString().trim().slice(0, 600)));
c.stderr.on("data", (d) => console.log("[err]", d.toString().trim().slice(0, 1000)));
c.on("exit", (code, sig) => console.log("EXIT", code, sig));

const get = (p) =>
  new Promise((res) => {
    const req = http.get(`http://127.0.0.1:9622${p}`, (r) => {
      let b = "";
      r.on("data", (x) => (b += x));
      r.on("end", () => res(b));
    });
    req.on("error", (e) => res("ERR " + e.code));
    req.setTimeout(2000, () => req.destroy());
  });

for (let i = 0; i < 15; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const v = await get("/json/version");
  console.log(`t${i + 1}:`, String(v).slice(0, 160).replace(/\n/g, " "));
  if (!String(v).startsWith("ERR")) {
    console.log("CDP UP");
    break;
  }
}
spawn("taskkill", ["/PID", String(c.pid), "/T", "/F"], { stdio: "ignore" });
setTimeout(() => process.exit(0), 1000);
