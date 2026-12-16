import { $app, Console, done } from "./deps.mjs";
import { forward } from "./forward.mjs";

const RANK = { OFF: 0, ERROR: 1, WARN: 2, INFO: 3, DEBUG: 4, ALL: 5 };

/**
 * 按日志等级输出一行日志。
 * util 的 Console.info / warn / error / debug 会自动加 emoji 前缀，
 * 这里统一走 Console.log，自己判断等级，前缀用 [INFO] 这样的纯文字。
 * @param {keyof RANK} level 这条日志的等级
 * @param {unknown[]} parts 日志内容
 */
const write = (level, parts) => {
	if (RANK[Console.logLevel] >= RANK[level]) Console.log(`[${level}]`, ...parts);
};

/** 不带 emoji 的日志函数，等级由模块参数 LogLevel 决定 */
export const log = {
	error: (...parts) => write("ERROR", parts),
	warn: (...parts) => write("WARN", parts),
	info: (...parts) => write("INFO", parts),
	debug: (...parts) => write("DEBUG", parts),
};

/**
 * 应用模块参数里的日志等级；没填就保持默认。
 * @param {string|undefined} level OFF / ERROR / WARN / INFO / DEBUG / ALL
 */
export function setLogLevel(level) {
	if (level) Console.logLevel = level;
}

/** Surge 面板的 style 在 Stash 磁贴上对应的底色和图标 */
const TILES = { good: ["#34C759", "checkmark.circle"], alert: ["#FF9F0A", "exclamationmark.triangle"], error: ["#FF453A", "xmark.circle"], info: ["#636366", "waveform"] };

/** 纯 JS 计算字符串的 UTF-8 字节长度（不依赖 TextEncoder，兼容代理工具 JSC 环境） */
function utf8ByteLength(text) {
	let bytes = 0;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		if (code < 0x80) bytes += 1;
		else if (code < 0x800) bytes += 2;
		else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
			const next = text.charCodeAt(i + 1);
			if (next >= 0xdc00 && next <= 0xdfff) {
				bytes += 4;
				i++;
				continue;
			}
			bytes += 3;
		} else bytes += 3;
	}
	return bytes;
}

/**
 * 结束脚本。util 的 done 每次都会打印带 emoji 的「执行结束」两行，
 * 这里先把日志关掉再调用它，结束信息由各脚本自己的日志负责。
 * 本地响应统一写成 { response }（Surge 的形状）；Quantumult X 要把它拆开，放行要自己转发；Stash 磁贴要底色和图标；
 * Shadowrocket 为本地模拟响应补上显式 Content-Length，避免 POST 请求长度干扰响应体边界。
 * @param {object} payload 交给 `$done` 的内容
 * @returns {Promise<void>|void} Quantumult X 放行时要等原服务器的响应
 */
export function complete(payload) {
	Console.logLevel = "OFF";
	if ($app === "Quantumult X") return payload.response ? done(payload.response) : forward().then(done);
	if ($app === "Stash" && payload.style) {
		const { style, ...tile } = payload;
		const [backgroundColor, icon] = TILES[style] ?? TILES.info;
		return done({ ...tile, backgroundColor, icon });
	}
	if ($app === "Shadowrocket" && payload && typeof payload === "object" && payload.response && typeof payload.response === "object") {
		const headers = { ...payload.response.headers };
		const hasLength = Object.keys(headers).some(key => key.toLowerCase() === "content-length");
		if (!hasLength) {
			const body = payload.response.body;
			if (typeof body === "string") headers["Content-Length"] = String(utf8ByteLength(body));
			else if (ArrayBuffer.isView(body)) headers["Content-Length"] = String(body.byteLength);
		}
		// Shadowrocket http-request 读过 $request.body 后会用顶层 body/bodyBytes 覆盖 response.body，必须在顶层镜像一份
		const mirrored = { ...payload, response: { ...payload.response, headers } };
		if (payload.response.body !== undefined && mirrored.body === undefined) mirrored.body = payload.response.body;
		if (payload.response.bodyBytes !== undefined && mirrored.bodyBytes === undefined) mirrored.bodyBytes = payload.response.bodyBytes;
		return done(mirrored);
	}
	done(payload);
}
