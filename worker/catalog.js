import { writeFile } from "node:fs/promises";
import { listTests, loadTest } from "../server/content.js";

const catalog = [];
for (const { kind, subject, id } of await listTests()) {
  catalog.push(await loadTest(kind, subject, id));
}
await writeFile(new URL("./catalog.json", import.meta.url), JSON.stringify(catalog));
