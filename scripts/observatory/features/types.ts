import type { SkillProfile } from '../types.js'

export interface FeatureSkill extends Omit<SkillProfile, 'metric'> {
  example: string
}

export interface FeatureCatalog {
  skills: FeatureSkill[]
  tools: string[]
  externalTools: string[]
  handoffs: { from: string; to: string; example: string }[]
}

export interface Feature extends FeatureSkill {
  title: string
  area: string
  color: string
  next: string[]
}

export interface Journey {
  id: string
  label: string
  title: string
  intro: string
  steps: { skill: string; title: string; text: string }[]
  decision: string
  alternative: string
}

export interface Exchange {
  from: string
  to: string
  evidence: string
  source: string
}

export interface FeatureMap extends FeatureCatalog {
  skills: Feature[]
  journeys: Journey[]
  exchanges: Exchange[]
  fingerprint: string
}
