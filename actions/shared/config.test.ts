import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { loadConfig } from "./config.ts";

describe("loadConfig", () => {
  const start = process.cwd();
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "config-"));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(start);
  });

  const write = (path: string, region: string) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), `export default { storage: { region: "${region}" }, pullZone: { minimumTls: "1.2" } };\n`);
  };

  test("reads bunny.config.ts from the working directory", async () => {
    write("bunny.config.ts", "NY");

    const config = await loadConfig();

    assert.equal(config.storage.region, "NY");
    assert.equal(config.pullZone.EnableTLS1, false);
  });

  test("uses the defaults when there is no bunny.config.ts", async () => {
    assert.equal((await loadConfig()).storage.region, "DE");
    assert.equal((await loadConfig("")).storage.region, "DE");
  });

  test("reads the file the config input names, relative to the working directory", async () => {
    write("bunny.config.ts", "NY");
    write("config/mirror/bunny.config.ts", "LA");

    assert.equal((await loadConfig("config/mirror/bunny.config.ts")).storage.region, "LA");
  });

  test("fails when the file the config input names does not exist", async () => {
    write("bunny.config.ts", "NY");

    await assert.rejects(loadConfig("config/mirror/bunny.config.ts"), /No config at config\/mirror\/bunny\.config\.ts/);
  });
});
