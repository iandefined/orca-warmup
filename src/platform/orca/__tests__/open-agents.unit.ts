import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vite-plus/test";

import { installedPluginKey } from "@/platform/orca/open-agents";

const profile = join(tmpdir(), "orca-profile");
const hash = "a".repeat(64);

test.each(["iandefined.warmup", "some-fork.warmup", "local.warmup"])("targets its own installed copy %s", (key) => {
  expect(installedPluginKey(profile, join(profile, "plugins", key, hash, "src"))).toBe(key);
});

test("opens the local key for a development folder", () => {
  expect(installedPluginKey(profile, join(tmpdir(), "warmup-dev", "src"))).toBe("local.warmup");
});

test("does not open another copy for an unrecognized installed directory", () => {
  expect(installedPluginKey(profile, join(profile, "plugins", "iandefined.other", hash, "src"))).toBeNull();
  expect(installedPluginKey(profile, join(profile, "plugins", "iandefined.warmup", "invalid", "src"))).toBeNull();
});
