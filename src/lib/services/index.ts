import { GOOGLE_TASKS } from '../flags'
import type { ServiceId } from '../types'
import { github } from './github'
import { gtasks } from './gtasks'
import { jira } from './jira'
import { linear } from './linear'
import { todoist } from './todoist'
import type { Service } from './types'

// The connected services, in the order Settings shows them.

const ALL: Service[] = [github, todoist, linear, jira, gtasks]

/** The ones offered (Google Tasks is off for now, flags.ts). */
export const SERVICES: Service[] = ALL.filter((s) => GOOGLE_TASKS || s.id !== 'gtasks')

export const serviceById = (id: ServiceId): Service => ALL.find((s) => s.id === id) ?? github
