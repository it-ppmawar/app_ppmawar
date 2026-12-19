import { cookies } from 'next/headers';

/**
 * Mengambil JWT token dari header Authorization (Bearer) untuk aplikasi native/APK,
 * atau dari cookie HTTP-only 'token' untuk sesi browser/web.
 */
export async function getRequestToken(request: Request): Promise<string | null> {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }

  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get('token')?.value;
    if (cookieToken) return cookieToken;
  } catch {
    // Abaikan jika dipanggil tanpa cookie context
  }

  return null;
}
