import Fastify from "fastify";
import { loggerConfig } from "./config/logger.config.js";

/**
 * Proxy trust for `request.ip`: trusts exactly one hop, the immediate peer.
 *
 * On Cloud Run that peer is always Google's front end, which appends the
 * connecting client's address to X-Forwarded-For, so `request.ip`, and with it
 * the rate-limit key, is the right-most entry: the real client. The container
 * has no other network path, which is what makes trusting the peer without
 * checking its address safe here.
 *
 * Fastify 5.12.1 ignores the numeric `trustProxy: 1` (GHSA-3m5p-2c4r-xxw2),
 * because hop counts are spoofable wherever the origin is reachable directly.
 * Left as a number, every request would key on the front end's address and
 * share one rate-limit bucket. Do not use `true`: it picks the left-most
 * entry, which the client writes itself. If a load balancer, Cloud Armor or a
 * Firebase Hosting rewrite is ever put in front of the service, trust one more
 * hop per extra proxy.
 * @param {string} _address - Address of the hop being checked
 * @param {number} hop - 0 for the socket peer, 1 for the next entry inwards
 * @returns {boolean}
 */
function trustFrontEndHop(_address, hop) {
	return hop === 0;
}

/**
 * Creates and returns a Fastify instance
 * @returns {import('fastify').FastifyInstance}
 */
export function createServer() {
	const server = Fastify({
		logger: loggerConfig,
		trustProxy: trustFrontEndHop,
	});

	return server;
}
