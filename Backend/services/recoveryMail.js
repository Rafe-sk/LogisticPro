import { createHash } from 'node:crypto'
import { mkdir, open, rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { config } from '../config.js'

export const hash = (value) => createHash('sha256').update(value).digest('hex')

export async function sendRecoveryMail(email, token) {
    const link = new URL('/reset-password', config.origin)
    link.hash = new URLSearchParams({ token }).toString()
    const message = {
        to: email,
        subject: 'Reset your LogisticPro password',
        text: `Open this link within 15 minutes to reset your password: ${link}`
    }
    if (config.recoveryMode === 'mailbox') {
        await mkdir(config.mailboxDir, { recursive: true, mode: 0o700 })
        const target = join(config.mailboxDir, `${hash(email)}.json`)
        const temporary = `${target}.${randomUUID()}`
        const file = await open(temporary, 'wx', 0o600)
        try {
            await file.writeFile(JSON.stringify({ ...message, url: link.href }))
        } finally {
            await file.close()
        }
        await rename(temporary, target)
        return
    }
    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...message, from: config.recoveryFrom }),
        signal: AbortSignal.timeout(5_000)
    })
    if (!response.ok) throw new Error('Recovery provider rejected the email')
}
