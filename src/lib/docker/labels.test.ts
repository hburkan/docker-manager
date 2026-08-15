import { describe, expect, it } from "vitest";
import {
  parseConfigFiles,
  isAapanelManaged,
  classifySource,
  appSourceLabel,
  getComposeInfo,
} from "./labels";

describe("parseConfigFiles", () => {
  it("splits on comma", () => {
    expect(parseConfigFiles("/a/docker-compose.yml,/a/compose.override.yml")).toEqual([
      "/a/docker-compose.yml",
      "/a/compose.override.yml",
    ]);
  });

  it("handles null/undefined/empty", () => {
    expect(parseConfigFiles(null)).toEqual([]);
    expect(parseConfigFiles(undefined)).toEqual([]);
    expect(parseConfigFiles("")).toEqual([]);
  });
});

describe("classifySource", () => {
  it("detects aaPanel managed apps", () => {
    expect(classifySource({ createdBy: "bt_apps" })).toBe("aapanel");
  });

  it("detects compose via compose labels", () => {
    expect(classifySource({ "com.docker.compose.project": "web" })).toBe("compose");
  });

  it("falls back to standalone", () => {
    expect(classifySource({ foo: "bar" })).toBe("standalone");
    expect(classifySource({})).toBe("standalone");
  });
});

describe("isAapanelManaged", () => {
  it("detects the bt_apps marker", () => {
    expect(isAapanelManaged({ createdBy: "bt_apps" })).toBe(true);
    expect(isAapanelManaged({})).toBe(false);
  });
});

describe("appSourceLabel", () => {
  it("labels sources", () => {
    expect(appSourceLabel("aapanel", true)).toBe("aaPanel / Docker Compose");
    expect(appSourceLabel("aapanel", false)).toBe("aaPanel / Standalone");
    expect(appSourceLabel("compose", true)).toBe("Docker Compose");
    expect(appSourceLabel("standalone", false)).toBe("Standalone Docker");
    expect(appSourceLabel("unknown", false)).toBe("Unknown");
  });
});

describe("getComposeInfo", () => {
  it("reads compose labels into ComposeInfo", () => {
    const info = getComposeInfo({
      "com.docker.compose.project": "web",
      "com.docker.compose.service": "nginx",
      "com.docker.compose.project.working_dir": "/srv/web",
      "com.docker.compose.project.config_files": "/srv/web/docker-compose.yml,/srv/web/compose.override.yml",
      "com.docker.compose.config-hash": "abc",
      "com.docker.compose.version": "2.24.0",
    });
    expect(info.project).toBe("web");
    expect(info.service).toBe("nginx");
    expect(info.workingDir).toBe("/srv/web");
    expect(info.configFiles).toEqual(["/srv/web/docker-compose.yml", "/srv/web/compose.override.yml"]);
    expect(info.composeFile).toBe("/srv/web/docker-compose.yml");
    expect(info.version).toBe("2.24.0");
  });

  it("returns nulls for non-compose containers", () => {
    const info = getComposeInfo({});
    expect(info.project).toBeNull();
    expect(info.service).toBeNull();
    expect(info.configFiles).toEqual([]);
  });
});