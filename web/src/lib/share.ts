export async function shareText(text: string): Promise<'shared' | 'copied' | 'failed'> {
  const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> }
  if (nav.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await nav.share({ text })
      return 'shared'
    } catch {
      /* cancelled: fall through to copy */
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'failed'
  }
}

/** Site root including the deploy base path (e.g. GitHub Pages serves under /repo-name/). */
export const siteUrl = () => (typeof location !== 'undefined' ? (location.origin + import.meta.env.BASE_URL).replace(/\/$/, '') : '')
