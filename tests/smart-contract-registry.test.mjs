import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const run = (...args) => execFileSync(process.execPath, ["scripts/sf-contract.mjs", ...args], {cwd: root, encoding: "utf8"});

test("whole composite manifests are generated into the searchable registry", () => {
  run("build");
  const registry = JSON.parse(readFileSync(new URL("../contracts/generated/smart-component-contract-registry.json", import.meta.url), "utf8"));
  assert.equal(registry.schema, "simai.smart-component-contract-registry.v2");
  // Rises with each component the Framework publishes; sf-popover made it 51, and
  // the four components now in package pro (then named larena) leaving the free source made it 47,
  // and sf-page-header made it 48, and sf-resizer 49, and sf-profile-picker 50, and sf-empty-state 51, and sf-copy-button 52, and sf-help-mark 53, and sf-theme-generator 54, and sf-image-field 55, and sf-accordion 56, and sf-quantity 57, and sf-menu 58, and sf-code-input 59, and sf-progress-ring 60, and sf-site-header 61, and sf-search 62, and sf-settings-menu 63, and sf-pager 64, and sf-contents 65, and sf-rich-text 66, and sf-lookup 67; 66 again when sf-settings-menu
  // was folded into sf-context-menu (owner, 2026-10-30), and sf-include 67 again; 66 when sf-toggle was swept (2026-11-02);
  // 68 with sf-confirm and sf-confirm-change, block confirm, the second moved in from package pro (2026-11-03);
  // 69 with sf-alert-bar (2026-11-05); 71 with sf-list and sf-list-feed, block list (2026-11-05); 72 with sf-language (2026-11-06); 73 with sf-settings (2026-11-06);
  // 75 with sf-wizard and sf-wizard-step (2026-11-06); 78 with sf-tile-metric, sf-list-attention and sf-progress-run (2026-11-07);
  // 81 with sf-input-choice, sf-list-description and sf-list-timeline (2026-11-08); 82 with sf-time and 83 with sf-change (C40, 2026-11-10); 84 with sf-tag-group (C145, 2026-11-14);
  // 85 with sf-form (C182, 2026-11-14); 86 with sf-display-settings (C196, 2026-11-15);
  // 87 with sf-bulk-actions (C295, 2026-11-17); 88 with sf-cards (owner decision 2026-12-15).
  // The number is pinned so an addition is an edit somebody made rather than a
  // count that drifted -- a component appearing in the registry by accident is
  // exactly what this would otherwise miss.
  assert.equal(registry.entries.length, 88);
  for (const id of ["smart.sortable", "smart.editor-overlay", "smart.editor-inline"]) assert.ok(registry.entries.some((entry) => entry.id === id), id);
  // The Pro components are not part of the free registry (package pro).
  for (const id of ["smart.admin-menu", "smart.data-view", "smart.data-view-composite", "smart.property-view"]) {
    assert.ok(!registry.entries.some((entry) => entry.id === id), `${id} is in package pro`);
  }
  assert.ok(registry.entries.some(({id}) => id === "smart.segmented"));
  assert.ok(registry.entries.every(({reuse_mode}) => ["whole", "parts", "both"].includes(reuse_mode)));
  assert.ok(registry.entries.every(({contract_schema}) => contract_schema.version === 2));
});


test("CLI describes and verifies a free component", () => {
  const packet = JSON.parse(run("describe", "smart.button", "--format", "ai"));
  assert.equal(packet.public_abi.custom_element, "sf-button");
  assert.equal(packet.conformance.compatibility.contract_schema.version, 2);
  assert.deepEqual(JSON.parse(run("verify", "smart.button")), {ok: true, verified: ["smart.button"]});
});
