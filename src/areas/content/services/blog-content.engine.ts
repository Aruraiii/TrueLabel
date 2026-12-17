import { BlogPostStatus } from '../models/blog-post.entity';

/**
 * Feature N6: Health and food blog/vlog
 * Pure zero-DB domain engine for allowed-host video embed validation,
 * lifecycle status transitions, slug generation, and XSS-safe article rendering.
 */

export interface VideoEmbedValidationResult {
  valid: boolean;
  provider?: 'youtube' | 'vimeo';
  embedUrl?: string;
  error?: string;
}

export interface StatusTransitionValidationResult {
  valid: boolean;
  effectiveStatus: BlogPostStatus;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  error?: string;
}

const YOUTUBE_ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const VIMEO_ALLOWED_HOSTS = new Set([
  'vimeo.com',
  'www.vimeo.com',
  'player.vimeo.com',
]);

const ALLOWED_TRANSITIONS: Record<BlogPostStatus, BlogPostStatus[]> = {
  draft: ['draft', 'scheduled', 'published', 'archived'],
  scheduled: ['draft', 'scheduled', 'published', 'archived'],
  published: ['published', 'archived', 'draft'],
  archived: ['archived', 'draft'],
};

export class BlogContentEngine {
  /**
   * Validate and normalize YouTube or Vimeo URLs into privacy-friendly HTTPS embed URLs.
   * Rejects non-HTTP(S) schemes and any host outside the allowlist.
   */
  validateAndNormalizeVideoUrl(rawUrl: string): VideoEmbedValidationResult {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
      return { valid: false, error: 'Video URL is required for video posts.' };
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { valid: false, error: 'Video URL must be a valid https:// YouTube or Vimeo link.' };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, error: 'Video URL must use https://.' };
    }

    const host = parsed.hostname.toLowerCase();

    if (YOUTUBE_ALLOWED_HOSTS.has(host)) {
      const videoId = this.extractYouTubeId(parsed, host);
      if (!videoId) {
        return {
          valid: false,
          error: 'Could not extract a valid YouTube video ID from the provided URL.',
        };
      }
      return {
        valid: true,
        provider: 'youtube',
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
      };
    }

    if (VIMEO_ALLOWED_HOSTS.has(host)) {
      const videoId = this.extractVimeoId(parsed);
      if (!videoId) {
        return {
          valid: false,
          error: 'Could not extract a valid Vimeo video ID from the provided URL.',
        };
      }
      return {
        valid: true,
        provider: 'vimeo',
        embedUrl: `https://player.vimeo.com/video/${videoId}`,
      };
    }

    return {
      valid: false,
      error: `Host "${host}" is not allowed. Only YouTube and Vimeo embeds are permitted.`,
    };
  }

  /**
   * Validate and resolve lifecycle transition (draft -> scheduled -> published -> archived).
   * If scheduledAt is in the past or now, scheduled posts resolve directly to published.
   */
  resolveStatusTransition(
    currentStatus: BlogPostStatus,
    targetStatus: BlogPostStatus,
    scheduledAtInput?: string | Date | null,
    existingPublishedAt?: Date | null,
    now: Date = new Date(),
  ): StatusTransitionValidationResult {
    const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(targetStatus)) {
      return {
        valid: false,
        effectiveStatus: currentStatus,
        scheduledAt: null,
        publishedAt: existingPublishedAt ?? null,
        error: `Cannot transition post from "${currentStatus}" to "${targetStatus}".`,
      };
    }

    if (targetStatus === 'scheduled') {
      if (!scheduledAtInput) {
        return {
          valid: false,
          effectiveStatus: currentStatus,
          scheduledAt: null,
          publishedAt: existingPublishedAt ?? null,
          error: 'A scheduled publish date and time is required when scheduling a post.',
        };
      }
      const parsedDate =
        scheduledAtInput instanceof Date ? scheduledAtInput : new Date(scheduledAtInput);
      if (Number.isNaN(parsedDate.getTime())) {
        return {
          valid: false,
          effectiveStatus: currentStatus,
          scheduledAt: null,
          publishedAt: existingPublishedAt ?? null,
          error: 'Scheduled publish date is invalid.',
        };
      }

      if (parsedDate.getTime() <= now.getTime()) {
        return {
          valid: true,
          effectiveStatus: 'published',
          scheduledAt: null,
          publishedAt: existingPublishedAt ?? now,
        };
      }

      return {
        valid: true,
        effectiveStatus: 'scheduled',
        scheduledAt: parsedDate,
        publishedAt: null,
      };
    }

    if (targetStatus === 'published') {
      return {
        valid: true,
        effectiveStatus: 'published',
        scheduledAt: null,
        publishedAt: existingPublishedAt ?? now,
      };
    }

    if (targetStatus === 'draft') {
      return {
        valid: true,
        effectiveStatus: 'draft',
        scheduledAt: null,
        publishedAt: null,
      };
    }

    return {
      valid: true,
      effectiveStatus: 'archived',
      scheduledAt: null,
      publishedAt: existingPublishedAt ?? null,
    };
  }

  /**
   * Generate a URL-safe slug from a title or category name.
   */
  generateSlug(input: string): string {
    const cleaned = String(input || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    return cleaned || `post-${Date.now()}`;
  }

  /**
   * Escape HTML to prevent XSS and render structured paragraphs, headings (## ), and bullet lists (- ).
   */
  sanitizeBodyToHtml(rawBody: string): string {
    const escaped = this.escapeHtml(String(rawBody || '').replace(/\r\n/g, '\n'));
    const blocks = escaped.split(/\n{2,}/);
    const htmlParts: string[] = [];

    for (const block of blocks) {
      const trimmed = block.trim();
      if (!trimmed) continue;

      const lines = trimmed.split('\n').map((l) => l.trim());
      if (lines.every((l) => l.startsWith('- ') || l.startsWith('* '))) {
        const items = lines
          .map((l) => `<li>${l.slice(2).trim()}</li>`)
          .join('');
        htmlParts.push(`<ul class="list-disc pl-5 space-y-1.5 my-3">${items}</ul>`);
        continue;
      }

      if (lines.length === 1 && lines[0].startsWith('## ')) {
        htmlParts.push(
          `<h2 class="text-xl font-bold text-slate-900 dark:text-white mt-6 mb-2">${lines[0].slice(3).trim()}</h2>`,
        );
        continue;
      }

      if (lines.length === 1 && lines[0].startsWith('### ')) {
        htmlParts.push(
          `<h3 class="text-lg font-bold text-slate-900 dark:text-white mt-5 mb-1.5">${lines[0].slice(4).trim()}</h3>`,
        );
        continue;
      }

      htmlParts.push(
        `<p class="leading-relaxed text-slate-700 dark:text-slate-200 my-3">${lines.join('<br />')}</p>`,
      );
    }

    return htmlParts.join('\n');
  }

  private extractYouTubeId(parsed: URL, host: string): string | null {
    let candidate = '';
    if (host === 'youtu.be') {
      candidate = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (parsed.pathname.startsWith('/embed/')) {
      candidate = parsed.pathname.slice('/embed/'.length).split('/')[0] || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      candidate = parsed.pathname.slice('/shorts/'.length).split('/')[0] || '';
    } else {
      candidate = parsed.searchParams.get('v') || '';
    }

    return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
  }

  private extractVimeoId(parsed: URL): string | null {
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || '';
    return /^\d{6,12}$/.test(last) ? last : null;
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
