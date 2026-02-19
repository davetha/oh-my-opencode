type HealthEntry = {
  reason: string
  unhealthySince: number
  cooldownUntil?: number
}

export class ProviderHealthManager {
  private readonly state = new Map<string, HealthEntry>()

  markUnhealthy(modelString: string, reason: string, cooldownMs?: number): void {
    this.state.set(modelString, {
      reason,
      unhealthySince: Date.now(),
      cooldownUntil: cooldownMs != null ? Date.now() + cooldownMs : undefined,
    })
  }

  markUnhealthyAt(modelString: string, reason: string, unhealthySince: number, cooldownUntil: number): void {
    this.state.set(modelString, { reason, unhealthySince, cooldownUntil })
  }

  isHealthy(modelString: string): boolean {
    const entry = this.state.get(modelString)
    if (!entry) return true
    if (entry.cooldownUntil == null) return false
    return Date.now() > entry.cooldownUntil
  }

  getHealthStatus(modelString: string): { healthy: boolean; reason?: string; cooldownUntil?: number } {
    const entry = this.state.get(modelString)
    if (!entry) return { healthy: true }
    const healthy = entry.cooldownUntil != null && Date.now() > entry.cooldownUntil
    return { healthy, reason: entry.reason, cooldownUntil: entry.cooldownUntil }
  }

  getNextHealthy<T extends { model: string }>(entries: T[]): T | null {
    for (const entry of entries) {
      if (this.isHealthy(entry.model)) return entry
    }
    return null
  }

  resetAll(): void {
    this.state.clear()
  }
}
