import catalog from './agents.generated.json';

export interface Agent {
  id: string;
  name: string;
  description: string;
  model: string;
  effort: string;
}

// Generated from commander/cowork-plugin/agents/*.md by npm run gen:agents.
export const agents: Agent[] = catalog;
