import { ServiceUnavailableException } from '@nestjs/common'
import { setting } from '../../db'

export async function sendCode(
  recipient: string,
  purpose: 'register' | 'reset',
  code: string,
  minutes: number,
) {
  const subject =
    purpose === 'register'
      ? 'Verifikasi email pelanggan'
      : 'Atur ulang kata sandi'
  try {
    const response = await fetch('https://api.mailketing.co.id/api/v2/send', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Token': setting('MAILKETING_API_TOKEN'),
      },
      body: JSON.stringify({
        from_name: setting('MAILKETING_FROM_NAME'),
        from_email: setting('MAILKETING_FROM_EMAIL'),
        recipient,
        subject,
        content: `<p>${subject}</p><p>Salin kode berikut ke halaman akun toko dalam ${minutes} menit.</p><p><strong>${code}</strong></p><p>Jangan bagikan kode ini. Abaikan email ini jika Anda tidak memintanya.</p>`,
      }),
    })
    if (!response.ok || (await response.json()).success !== true) throw Error()
  } catch {
    throw new ServiceUnavailableException(
      'Email belum bisa dikirim. Coba lagi nanti.',
    )
  }
}
