#!/usr/bin/env bun
// Shim through 1.0: the 0.1.x plugin, launchd plists and the card's goal check call src/cli.ts.
export * from "../packages/core/src/cli";
import { isMain, main } from "../packages/core/src/cli";

if (isMain(import.meta.url)) process.exit(await main(process.argv.slice(2)));
