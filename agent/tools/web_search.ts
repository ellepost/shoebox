import { disableTool } from "eve/tools";

// Shoebox never needs the web, and on direct Gemini eve's default web_search adds Google Search
// grounding, which the free tier rejects with 429 on every turn.
export default disableTool();
