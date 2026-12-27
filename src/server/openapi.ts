export function buildOpenApiSpec(serverUrl = '') {
  return {
    openapi: '3.1.0',
    info: {
      title: 'RGM Command Deck API',
      version: '1.0.0',
      description:
        'Multi-Hotel Commercial Strategy, Special-Rate Conflict & Displacement Governance, RGM MFA Channel Gate, and Market-Expansion Playbooks API.',
    },
    servers: serverUrl ? [{ url: serverUrl }] : [{ url: '/' }],
    paths: {
      '/api/v1/health': {
        get: { summary: 'Health check', responses: { '200': { description: 'OK' } } },
      },
      '/api/v1/imports/{type}': {
        post: {
          summary: 'Idempotent CSV/Excel batch ingestion (bookings | pnl | leads | rate_sheets)',
          parameters: [
            { name: 'type', in: 'path', required: true, schema: { type: 'string', enum: ['bookings', 'pnl', 'leads', 'rate_sheets'] } },
          ],
          responses: { '200': { description: 'Accepted and quarantined counts' } },
        },
      },
      '/api/v1/webhooks/inbound/{source}': {
        post: {
          summary: 'HMAC-SHA256 signed, replay-protected inbound webhook',
          parameters: [{ name: 'source', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Verified and ingested' }, '401': { description: 'Invalid signature or replay' } },
        },
      },
      '/api/v1/conflicts/evaluate': {
        post: {
          summary: 'Runs Special-Rate Fencing + Net Contribution & Displacement calculation',
          responses: { '200': { description: 'Evaluation and ConflictCase result' } },
        },
      },
      '/api/v1/channel-restrictions': {
        post: {
          summary: 'Submits a PENDING_RGM channel restriction request',
          responses: { '201': { description: 'Created PENDING_RGM request' } },
        },
      },
      '/api/v1/channel-restrictions/{id}/decision': {
        post: {
          summary: 'REGIONAL_GM + verified TOTP MFA only decision (APPROVED / REJECTED)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Decision applied with immutable audit log' },
            '403': { description: 'Forbidden for non-RGM roles or missing MFA verification' },
          },
        },
      },
      '/api/v1/workflows/playbooks/{id}/launch': {
        post: {
          summary: 'Launches an idempotent automated market-expansion playbook run',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Workflow run state and step logs' } },
        },
      },
      '/api/v1/reports/rgm-command-center': {
        get: {
          summary: 'One-page-per-property Net RevPAR, GOPPAR, Channel Acq Cost %, and FX-adjusted totals',
          responses: { '200': { description: 'Command center report' } },
        },
      },
    },
  };
}
