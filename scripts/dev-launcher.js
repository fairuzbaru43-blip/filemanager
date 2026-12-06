const { spawn } = require("node:child_process");
const path = require("node:path");

const serverPath = path.join(__dirname, "dev-server.js");
const child = spawn(process.execPath, [serverPath], {
  env: { ...process.env, NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA || "1" },
  stdio: "inherit"
});

child.on("error", error => {
  console.error("Could not start the local DriveBox server:", error.message);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  if (signal) process.exitCode = 1;
  else process.exitCode = code ?? 1;
});
