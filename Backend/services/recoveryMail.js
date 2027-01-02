import { createHash } from 'node:crypto'
import { mkdir, open, rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import emailjs from '@emailjs/nodejs'
import { config } from '../config.js'

const deliveryTimeoutMs = 5_000
export const hash = (value) => createHash('sha256').update(value).digest('hex')

export function sendRecoveryMail(email, token) {
    return sendAccountMail(email, token)
}

export function sendStaffInvitation({ email, name, role }, token) {
    return sendAccountMail(email, token, { name, role })
}

async function sendAccountMail(email, token, invitation) {
    if (config.recoveryMode === 'disabled') throw new Error('Recovery delivery is disabled')
    const link = new URL('/reset-password', config.origin)
    link.hash = new URLSearchParams({ token }).toString()
    if (config.recoveryMode === 'emailjs') {
        const { inviteTemplateId, recoveryTemplateId } = config.emailjs
        const params = invitation ? { email, ...invitation, activation_link: link.href } : { email, reset_link: link.href }
        return sendEmailJS(invitation ? inviteTemplateId : recoveryTemplateId, params)
    }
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
        signal: AbortSignal.timeout(deliveryTimeoutMs)
    })
    if (!response.ok) throw new Error('Recovery provider rejected the email')
}

async function sendEmailJS(templateId, params) {
    const { serviceId, publicKey, privateKey } = config.emailjs
    let timer
    try {
        // The SDK has no abort option. Stop waiting at the delivery deadline and never retry automatically.
        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Recovery delivery timed out')), deliveryTimeoutMs)
        })
        await Promise.race([emailjs.send(serviceId, templateId, params, { publicKey, privateKey }), deadline])
    } catch {
        throw new Error('Recovery delivery failed')
    } finally {
        clearTimeout(timer)
    }
}
