// Member B replaces this fail-closed stub. Never deploy with this marker: BOUNDARY_STUB
import type {Domain} from '../shared/contract'
function pending():never { throw new Error('Domain implementation pending') }
export const preview:Domain['preview'] = pending
export const candidates:Domain['candidates'] = pending
export const plan:Domain['plan'] = pending
