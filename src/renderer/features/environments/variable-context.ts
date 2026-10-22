import { createContext, useContext } from 'react';
import { DYNAMIC_VARIABLES } from '@core/variables/dynamic-variables';
import { lookup, type VariableScope, type VariableScopes } from '@core/variables/variable-resolver';

export interface VariableInfo {
  value: string;
  scope: VariableScope;
  secret: boolean;
}

export type VariableLookup = (name: string) => VariableInfo | undefined;

/** Lookup used by inputs to highlight `{{vars}}`; null disables highlighting. */
export const VariableContext = createContext<VariableLookup | null>(null);
export const useVariableLookup = () => useContext(VariableContext);

export function createLookup(scopes: VariableScopes, secretKeys: Set<string>): VariableLookup {
  return (name) => {
    if (DYNAMIC_VARIABLES[name]) return { value: 'Generated when the request is sent', scope: 'dynamic', secret: false };
    const found = lookup(name, scopes);
    return found && { ...found, secret: secretKeys.has(`${found.scope}:${name}`) };
  };
}
