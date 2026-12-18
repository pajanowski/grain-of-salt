import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * One-click sign-in landing point.
 *
 * The sign-in email's CTA is Supabase's `/auth/v1/verify` URL with this
 * route as `redirect_to`. Supabase consumes the emailed token and lands
 * the browser here with a one-time `?code=`. Exchanging that code needs
 * the PKCE verifier cookie the server client set during the original
 * `otpRequest` (both sides default to flowType "pkce"), so this only
 * succeeds in the same browser that requested the code.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	const code = url.searchParams.get('code');
	const requested = url.searchParams.get('next') ?? '/mise';
	// Same-origin relative paths only; the link is user-forwardable.
	const next = requested.startsWith('/') && !requested.startsWith('//') ? requested : '/mise';

	if (code) {
		const { error } = await locals.supabase.auth.exchangeCodeForSession(code);
		if (!error) throw redirect(303, next);
	}

	// Missing, expired, or cross-browser link: fall back to the code-entry
	// form on /auth, which works without the PKCE verifier.
	throw redirect(303, '/auth');
};
