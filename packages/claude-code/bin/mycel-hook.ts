#!/usr/bin/env bun
import { claudeMain } from "../src/cli";
process.exit(await claudeMain(["hook", ...process.argv.slice(2)]));
