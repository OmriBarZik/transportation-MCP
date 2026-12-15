import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const client = new Client({ name: "smoke", version: "0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: process.env, stderr: "ignore" }));
for (const [n, a] of JSON.parse(process.argv[2])) {
  const t = Date.now(); const r = await client.callTool({ name: n, arguments: a });
  console.log(`\n### ${n} ${JSON.stringify(a)} ${Date.now()-t}ms ${r.isError?"ERROR":""}\n` + r.content[0].text.slice(0, +(process.env.SHOW||1500)));
}
await client.close();
