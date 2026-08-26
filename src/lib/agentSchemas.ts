export const taskPlanJsonSchema: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  properties: {
    intent: {
      type: 'string',
      enum: ['chat', 'edit_current', 'generate_new', 'figure_from_analysis', 'analysis', 'data_transform', 'synthetic_data', 'app_action', 'unknown'],
    },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    goal: { type: 'string' },
    steps: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          type: {
            type: 'string',
            enum: ['chat', 'edit-current', 'generate-new', 'figure-from-analysis', 'run-analysis', 'transform-data', 'synthetic-data', 'app-action'],
          },
          appAction: {
            type: ['string', 'null'],
            enum: ['save-project', 'save-template', 'open-project', 'apply-template', 'open-svg', 'attach-data', 'attach-reference', 'visual-review', 'export-svg', null],
          },
          source: {
            type: 'string',
            enum: ['current-canvas', 'current-data', 'latest-analysis', 'synthetic', 'none'],
          },
          note: { type: 'string' },
          confirmBefore: { type: 'boolean' },
        },
        required: ['type', 'appAction', 'source', 'note', 'confirmBefore'],
      },
    },
    constraints: {
      type: 'object',
      additionalProperties: false,
      properties: {
        reestimate: { type: 'string', enum: ['allow', 'forbid', 'require'] },
        preserveCanvas: { type: 'boolean' },
        mutateOriginalData: { type: 'boolean' },
        useRecentAnalysis: { type: 'boolean' },
        useCurrentData: { type: 'boolean' },
        requireConfirmation: { type: 'boolean' },
      },
      required: ['reestimate', 'preserveCanvas', 'mutateOriginalData', 'useRecentAnalysis', 'useCurrentData', 'requireConfirmation'],
    },
    clarification: { type: 'string' },
  },
  required: ['intent', 'confidence', 'goal', 'steps', 'constraints', 'clarification'],
}
