import htm from 'htm'
import { h, type ComponentChildren, type VNode } from 'preact'

/** Elements from a template. Every value in it becomes text, never markup. */
export const html = htm.bind(h) as (strings: TemplateStringsArray, ...values: unknown[]) => VNode
export type Children = ComponentChildren
