/** Steps that choose the board of a product. Every choice must be one that Zoho just offered. */
import { randomUUID } from 'node:crypto'

import type { Board, BoardReading, BoardStatus, Project, Team } from './board-model.js'
import { plainName } from './board-model.js'
import { isWorkspace } from './board-store.js'
import { failure } from './link-failure.js'
import type { ZohoLink } from './link-model.js'
import {
  type Choices,
  itemNumber,
  type ProjectBoard,
  readBoard,
  readProject,
  readProjects,
  readTeams,
} from './sprints-reader.js'

export interface Preview {
  confirmation: string
  board: Board
  reading: BoardReading & { people: ReadonlyMap<string, string> }
}
export type Setup =
  | { step: 'team'; teams: Team[] }
  | { step: 'project'; team: Team; projects: Choices<Project> }
  | {
      step: 'columns'
      team: Team
      project: Project
      found: ProjectBoard
      /** Suggested or chosen columns, by identifier. */
      backlog: string
      active: string
      preview?: Preview
    }

async function projectsOf(link: ZohoLink, team: Team): Promise<Setup> {
  return { step: 'project', team, projects: await readProjects(link, team.id) }
}

/** First step. A single team needs no question. */
export async function startSetup(link: ZohoLink): Promise<Setup> {
  const teams = await readTeams(link)
  const [only] = teams
  return only && teams.length === 1 ? projectsOf(link, only) : { step: 'team', teams }
}

/** Undefined means that the page was old: the choice does not belong to the current step. */
export async function chooseTeam(link: ZohoLink, setup: Setup, id: string) {
  if (setup.step !== 'team') return undefined
  const team = setup.teams.find((item) => item.id === id)
  return team && projectsOf(link, team)
}

/** The column whose name says the same, or none. A wrong guess would be worse than a question. */
const named = (statuses: readonly BoardStatus[], name: string) =>
  statuses.find((status) => plainName(status.name) === plainName(name))?.id ?? ''

/** Choose the project and locate its board by the number of one of its tickets. */
export async function chooseProject(
  link: ZohoLink,
  setup: Setup,
  choice: { project: string; item: string },
): Promise<Setup | undefined> {
  if (setup.step !== 'project') return undefined
  const { team, projects } = setup
  const project = projects.items.find((item) => item.id === choice.project)
  if (!project) return undefined
  const found = await readProject(link, team.id, project.id, itemNumber(choice.item))
  const { items } = found.statuses
  return {
    step: 'columns',
    team,
    project,
    found,
    backlog: named(items, 'Backlog homologação'),
    active: named(items, 'Em Homologação'),
  }
}

/** Read the chosen columns before anything is saved. */
export async function previewColumns(
  link: ZohoLink,
  setup: Setup,
  choice: { backlog: string; active: string; workspace: string },
  readAt: () => string,
): Promise<Setup | undefined> {
  if (setup.step !== 'columns') return undefined
  const { team, project, found } = setup
  const find = (id: string) => found.statuses.items.find((status) => status.id === id)
  const backlog = find(choice.backlog)
  const active = find(choice.active)
  if (!backlog || !active) return undefined
  if (backlog.id === active.id) throw failure('sameColumn')
  const workspace = choice.workspace.trim()
  if (!isWorkspace(workspace)) throw failure('workspace')
  const { prefix, sprint } = found
  const board = { team: { ...team, workspace }, project, prefix, sprint, backlog, active }
  const reading = await readBoard(link, board, readAt)
  return {
    ...setup,
    team: board.team,
    backlog: backlog.id,
    active: active.id,
    preview: { board, reading, confirmation: randomUUID() },
  }
}
