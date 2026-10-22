import { csharpHttpClientGenerator } from './csharp';
import { curlBashGenerator, curlCmdGenerator, curlPowerShellGenerator } from './curl';
import { dartHttpGenerator } from './dart';
import { goHttpGenerator } from './go';
import { javascriptAxiosGenerator, javascriptFetchGenerator, nodeAxiosGenerator, nodeFetchGenerator } from './javascript';
import { javaHttpClientGenerator, javaOkHttpGenerator, kotlinOkHttpGenerator } from './jvm';
import { phpCurlGenerator, phpGuzzleGenerator } from './php';
import { pythonHttpxGenerator, pythonRequestsGenerator } from './python';
import { rubyNetHttpGenerator } from './ruby';
import { swiftUrlSessionGenerator } from './swift';
import type { CodeGenerator } from './types';

/** All generators, in menu order. A new language = one file + one line here. */
export const generators: CodeGenerator[] = [
  curlBashGenerator,
  curlPowerShellGenerator,
  curlCmdGenerator,
  javascriptFetchGenerator,
  javascriptAxiosGenerator,
  nodeFetchGenerator,
  nodeAxiosGenerator,
  pythonRequestsGenerator,
  pythonHttpxGenerator,
  phpCurlGenerator,
  phpGuzzleGenerator,
  javaOkHttpGenerator,
  javaHttpClientGenerator,
  csharpHttpClientGenerator,
  goHttpGenerator,
  rubyNetHttpGenerator,
  swiftUrlSessionGenerator,
  dartHttpGenerator,
  kotlinOkHttpGenerator,
];

export function findGenerator(id: string): CodeGenerator | undefined {
  return generators.find((g) => g.id === id);
}
