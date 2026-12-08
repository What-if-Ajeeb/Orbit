import { describe, expect, it } from 'vitest';

import { ARTIFACT_CONTENT_MAX, isArtifactType } from '@/engine/artifacts/types';
import { MAKE_TEMPLATES, getMakeTemplate } from '@/features/make/state/templates';

const FIXED_DATE = new Date(2026, 11, 2, 12, 0, 0);

describe('Make starter templates', () => {
  it('defines unique, editable artifact templates', () => {
    const ids = MAKE_TEMPLATES.map((template) => template.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(7);
    expect(MAKE_TEMPLATES.map((template) => template.id)).toEqual([
      'daily-plan',
      'email-triage',
      'research-brief',
      'slide-deck',
      'financial-model',
      'whiteboard',
      'dashboard',
    ]);

    for (const template of MAKE_TEMPLATES) {
      expect(isArtifactType(template.type)).toBe(true);
      expect(template.title.trim()).not.toBe('');
      expect(template.description.trim()).not.toBe('');
    }
  });

  it('builds non-empty content that stays inside the artifact limit', () => {
    for (const template of MAKE_TEMPLATES) {
      const title = template.buildTitle(FIXED_DATE);
      const content = template.buildContent(FIXED_DATE);

      expect(title).toContain('2026-12-02');
      expect(content.length).toBeGreaterThan(100);
      expect(content.length).toBeLessThan(ARTIFACT_CONTENT_MAX);
    }
  });

  it('uses the requested date without locale-dependent markup', () => {
    const daily = getMakeTemplate('daily-plan');
    const email = getMakeTemplate('email-triage');
    const dashboard = getMakeTemplate('dashboard');

    expect(daily?.buildContent(FIXED_DATE)).toContain('Wednesday, December 2, 2026');
    expect(email?.buildContent(FIXED_DATE)).toContain('2026-12-02');
    expect(dashboard?.buildContent(FIXED_DATE)).toContain('Wednesday, December 2, 2026');
  });

  it('stays script-free so previews never execute guest JavaScript', () => {
    for (const template of MAKE_TEMPLATES) {
      const content = template.buildContent(FIXED_DATE);

      expect(content).not.toMatch(/<script\b/i);
      expect(content).not.toMatch(/\son\w+\s*=/i);
    }
  });

  it('returns null for an unknown template id', () => {
    expect(getMakeTemplate('does-not-exist')).toBeNull();
  });
});
