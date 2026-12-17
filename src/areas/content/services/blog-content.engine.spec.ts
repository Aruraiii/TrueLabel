import { BlogContentEngine } from './blog-content.engine';

describe('BlogContentEngine (Feature N6)', () => {
  let engine: BlogContentEngine;

  beforeEach(() => {
    engine = new BlogContentEngine();
  });

  describe('validateAndNormalizeVideoUrl', () => {
    it('should normalize standard YouTube watch URLs to youtube-nocookie embed', () => {
      // Act
      const res = engine.validateAndNormalizeVideoUrl(
        'https://www.youtube.com/watch?v=E8ALHdqVbfQ',
      );

      // Assert
      expect(res.valid).toBe(true);
      expect(res.provider).toBe('youtube');
      expect(res.embedUrl).toBe('https://www.youtube-nocookie.com/embed/E8ALHdqVbfQ');
    });

    it('should normalize youtu.be short links', () => {
      // Act
      const res = engine.validateAndNormalizeVideoUrl('https://youtu.be/E8ALHdqVbfQ');

      // Assert
      expect(res.valid).toBe(true);
      expect(res.embedUrl).toBe('https://www.youtube-nocookie.com/embed/E8ALHdqVbfQ');
    });

    it('should normalize Vimeo URLs to player.vimeo.com', () => {
      // Act
      const res = engine.validateAndNormalizeVideoUrl('https://vimeo.com/76979871');

      // Assert
      expect(res.valid).toBe(true);
      expect(res.provider).toBe('vimeo');
      expect(res.embedUrl).toBe('https://player.vimeo.com/video/76979871');
    });

    it('should reject disallowed hosts and javascript/data URLs', () => {
      // Act & Assert
      expect(engine.validateAndNormalizeVideoUrl('https://evil.example.com/watch?v=12345678901').valid).toBe(false);
      expect(engine.validateAndNormalizeVideoUrl('javascript:alert(1)').valid).toBe(false);
      expect(engine.validateAndNormalizeVideoUrl('not-a-url').valid).toBe(false);
    });
  });

  describe('resolveStatusTransition', () => {
    const now = new Date('2026-12-17T10:00:00Z');

    it('should schedule a post for a future timestamp', () => {
      // Act
      const res = engine.resolveStatusTransition(
        'draft',
        'scheduled',
        '2026-12-18T10:00:00Z',
        null,
        now,
      );

      // Assert
      expect(res.valid).toBe(true);
      expect(res.effectiveStatus).toBe('scheduled');
      expect(res.scheduledAt).toBeInstanceOf(Date);
      expect(res.publishedAt).toBeNull();
    });

    it('should auto-publish if scheduledAt is in the past', () => {
      // Act
      const res = engine.resolveStatusTransition(
        'draft',
        'scheduled',
        '2026-12-16T10:00:00Z',
        null,
        now,
      );

      // Assert
      expect(res.valid).toBe(true);
      expect(res.effectiveStatus).toBe('published');
      expect(res.publishedAt).toEqual(now);
    });

    it('should reject scheduling without a valid date', () => {
      // Act
      const res = engine.resolveStatusTransition('draft', 'scheduled', '', null, now);

      // Assert
      expect(res.valid).toBe(false);
    });

    it('should block direct archived -> published transition without returning to draft first', () => {
      // Act
      const res = engine.resolveStatusTransition('archived', 'published', null, null, now);

      // Assert
      expect(res.valid).toBe(false);
    });
  });

  describe('sanitizeBodyToHtml', () => {
    it('should escape raw script/HTML tags and format headings, paragraphs, and lists', () => {
      // Arrange
      const body = `## Understanding Sodium\n\n<script>alert("xss")</script>\n\n- Check per 100g\n- Compare brands`;

      // Act
      const html = engine.sanitizeBodyToHtml(body);

      // Assert
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
      expect(html).toContain('<h2');
      expect(html).toContain('<ul');
      expect(html).toContain('<li>Check per 100g</li>');
    });
  });
});
