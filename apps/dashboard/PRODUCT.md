# Product

## Register

product

## Users

Operators, engineering leads, and internal admins who manage OAuth tenant access for applications and AI agents. They use the console while configuring tenants, reviewing connected accounts, rotating keys, tuning integration scopes, and controlling admin access.

## Product Purpose

OAuth Vault Admin is the control plane for an OAuth token broker. It should make sensitive delegation infrastructure legible: which tenants exist, which integrations are enabled, which connections are healthy, which API keys are active, and who has permission to change configuration.

## Brand Personality

Calm, precise, and security-minded. The interface should feel operational and trustworthy, with enough hierarchy for fast scanning and enough restraint for repeated daily use.

## Anti-references

Avoid marketing-style dashboards, oversized hero sections, decorative gradients, novelty controls, and generic SaaS card grids. The product should not look like a landing page or a demo shell.

## Design Principles

- Put operational state first: status, ownership, tenant context, and risky actions should be visible before secondary metadata.
- Keep controls familiar: standard tables, forms, filters, modals, and navigation should behave predictably.
- Make security posture readable: roles, active keys, revoked connections, webhook secrets, and admin-only affordances need clear states.
- Preserve density without flattening hierarchy: operators should scan tables quickly while still seeing what matters most.
- Reuse a small component vocabulary: tokens, buttons, badges, panels, tables, and form controls should remain consistent across pages.

## Accessibility & Inclusion

Target WCAG AA contrast for text, controls, focus states, and semantic status colors. Support keyboard navigation, visible focus, reduced motion preferences, and color-blind-safe redundant status labels.
