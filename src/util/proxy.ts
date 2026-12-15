/**
 * Node's built-in fetch ignores HTTPS_PROXY. If a proxy is configured in the
 * environment, route fetch through it (needed in corporate networks / sandboxes).
 */
export async function configureProxyFromEnv(log: (m: string) => void): Promise<void> {
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy ?? process.env.HTTP_PROXY ?? process.env.http_proxy;
  if (!proxy || process.env.NODE_USE_ENV_PROXY) return;
  try {
    const undici = await import("undici");
    undici.setGlobalDispatcher(new undici.EnvHttpProxyAgent());
    log("Using HTTP(S) proxy from environment.");
  } catch (err) {
    log(`Proxy configured but could not enable it: ${(err as Error).message}`);
  }
}
