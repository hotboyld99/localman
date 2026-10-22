import type { ResolvedHttpRequest } from '@shared/types/domain';

export interface GeneratorOptions {
  /** Indentation override; each generator defaults to its language's convention. */
  indent?: string;
}

/** One target language/library. Pure: no I/O, no access to app state. */
export interface CodeGenerator {
  id: string;
  name: string;
  /** Monaco language id used to highlight the output. */
  language: string;
  generate(request: ResolvedHttpRequest, options: GeneratorOptions): string;
}

export const DEFAULT_OPTIONS: GeneratorOptions = {};
