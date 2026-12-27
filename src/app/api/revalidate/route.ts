import { timingSafeEqual } from "node:crypto"
import type { NextRequest } from "next/server"
import { revalidatePath, revalidateTag } from "next/cache"
import { WP_CACHE_TAG } from "@/lib/graphql/fetch"

/**
 * On-demand cache purge, called by the WordPress mu-plugin `jsba-revalidate.php`
 * whenever a post or event is published, updated, unpublished or deleted
 * (including scheduled posts that WP-Cron publishes).
 *
 * POST /api/revalidate
 *   header  x-revalidate-secret: <REVALIDATE_SECRET>
 *   body    { "tags"?: string[], "paths"?: string[], "slug"?: string, "type"?: string }
 *
 * Always expires the shared WordPress tag immediately, so the next visitor gets fresh data.
 */

function authorized(request: NextRequest): boolean {
	const expected = process.env.REVALIDATE_SECRET
	const given = request.headers.get("x-revalidate-secret")
	if (!expected || !given) return false
	const a = Buffer.from(given)
	const b = Buffer.from(expected)
	return a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(request: NextRequest) {
	if (!authorized(request)) {
		return Response.json({ revalidated: false, message: "Unauthorized" }, { status: 401 })
	}

	let body: { tags?: unknown; paths?: unknown } = {}
	try {
		body = await request.json()
	} catch {
		// empty or invalid body: purge the default tag only
	}

	const tags = new Set<string>([WP_CACHE_TAG])
	if (Array.isArray(body.tags)) {
		for (const t of body.tags) if (typeof t === "string" && t.length > 0 && t.length <= 256) tags.add(t)
	}
	for (const tag of tags) revalidateTag(tag, { expire: 0 })

	const paths: string[] = []
	if (Array.isArray(body.paths)) {
		for (const p of body.paths) {
			if (typeof p === "string" && p.startsWith("/") && p.length <= 512) {
				revalidatePath(p)
				paths.push(p)
			}
		}
	}

	return Response.json({ revalidated: true, tags: [...tags], paths, now: Date.now() })
}

export function GET() {
	return Response.json({ message: "Use POST" }, { status: 405 })
}
