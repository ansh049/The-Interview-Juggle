import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { defineChannel, GET, HEAD } from "eve/channels";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

function resolveUiFile(relPath: string): string | null {
  const safeRel = relPath.replace(/^\/+/, "").replace(/\.\./g, "");
  const fullPath = resolve(process.cwd(), "dist", "ui", safeRel || "index.html");
  return existsSync(fullPath) ? fullPath : null;
}

export default defineChannel({
  routes: [
    GET("/", async () => {
      const indexPath = resolveUiFile("index.html");
      if (!indexPath) {
        return new Response(
          "<html><body style='font-family:sans-serif;background:#07090e;color:#f1f5f9;padding:2rem'><h1>The Interview Juggle</h1><p>UI bundle not built yet. Run <code>pnpm run build</code> (or <code>pnpm run ui</code> for local dev).</p></body></html>",
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      return new Response(readFileSync(indexPath), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }),

    HEAD("/", async () => {
      return new Response(null, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }),

    GET("/assets/:file", async (_request, { params }) => {
      const file = params.file ?? "";
      const assetPath = resolveUiFile(`assets/${file}`);
      if (!assetPath) {
        return new Response("Not found", { status: 404 });
      }
      const ext = extname(assetPath);
      return new Response(readFileSync(assetPath), {
        status: 200,
        headers: {
          "content-type": MIME_TYPES[ext] ?? "application/octet-stream",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }),
  ],
});
