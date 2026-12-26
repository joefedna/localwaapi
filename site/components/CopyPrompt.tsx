'use client'

import { useState } from 'react'

export const PROMPT = 'Read https://localwaapi.fedna.dev/install.md and follow it to set up WhatsApp for me.'

export default function CopyPrompt() {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(PROMPT)
    } catch {
      const area = document.createElement('textarea')
      area.value = PROMPT
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="prompt">
      <p className="prompt-text">
        <span className="prompt-mark" aria-hidden="true">
          &gt;
        </span>
        {PROMPT}
      </p>
      <button type="button" className="prompt-button" data-copy onClick={copy}>
        {copied ? 'Copied' : 'Copy prompt'}
      </button>
      <span className="sr" role="status">
        {copied ? 'Prompt copied' : ''}
      </span>
    </div>
  )
}
