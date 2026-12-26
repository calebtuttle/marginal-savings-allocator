import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import market from "./api/market.js";

const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

const port = Number(process.env.PORT || 4173);
createServer(async (req, res) => {
  try {
    const path = req.url.split("?")[0];
    if (path === "/api/market") return await market(req, res);
    const file = path === "/" ? "/index.html" : path;
    if (!/^\/(fonts\/)?[\w-]+(\.\w+)?$/.test(file)) {
      return res.writeHead(404).end();
    }
    const body = await readFile(new URL("./public" + file, import.meta.url));
    res.writeHead(200, { "Content-Type": types[extname(file)] || "text/plain" });
    res.end(body);
  } catch (error) {
    if (error.code === "ENOENT") return res.writeHead(404).end();
    console.error(error.message);
    res.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () =>
  console.log("Marginal Savings Allocator at http://127.0.0.1:" + port)
);
