/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { DatabaseSync, StatementSync } from 'node:sqlite';
import { aas } from 'aas-core';

export const UNCHANGED = 0;
export const UPDATED = 1;
export const ADDED = 2;

export type ShellState = typeof UNCHANGED | typeof UPDATED | typeof ADDED;

const initScanDatabase = `
CREATE TABLE IF NOT EXISTS shells (
    id TEXT PRIMARY KEY,
    state INTEGER NOT NULL,
    cleared INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS submodels (
    submodelId TEXT PRIMARY KEY,
    version TEXT,
    shellIds TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_submodels_submodelId ON submodels (submodelId);

CREATE TABLE IF NOT EXISTS conceptDescriptions (
    id TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conceptDescriptions_id ON conceptDescriptions (id);
`;

export class EndpointScanDatabase {
    private readonly db: DatabaseSync;
    private readonly deleteShellsSql: StatementSync;
    private readonly deleteSubmodelsSql: StatementSync;
    private readonly deleteConceptDescriptionsSql: StatementSync;
    private readonly insertSubmodelSql: StatementSync;
    private readonly updateSubmodelSql: StatementSync;
    private readonly insertConceptDescriptionSql: StatementSync;
    private readonly insertShellSql: StatementSync;
    private readonly updateShellSql: StatementSync;
    private readonly selectShellSql: StatementSync;
    private readonly selectSubmodelSql: StatementSync;
    private readonly selectConceptDescriptionSql: StatementSync;

    public constructor(file?: string) {
        this.db = new DatabaseSync(file ?? ':memory:', { timeout: 5000 });
        this.db.exec(initScanDatabase);
        this.deleteShellsSql = this.db.prepare('DELETE FROM shells');
        this.deleteSubmodelsSql = this.db.prepare('DELETE FROM submodels');
        this.deleteConceptDescriptionsSql = this.db.prepare('DELETE FROM conceptDescriptions');
        this.selectSubmodelSql = this.db.prepare('SELECT version, shellIds FROM submodels WHERE submodelId = ?');
        this.updateSubmodelSql = this.db.prepare('UPDATE submodels SET shellIds = ? WHERE submodelId = ?');
        this.insertSubmodelSql = this.db.prepare(
            'INSERT INTO submodels (submodelId, shellIds, version) VALUES (?, ?, ?)',
        );

        this.insertShellSql = this.db.prepare(
            'INSERT INTO shells (id, state, cleared) VALUES (?, ?, 0) ON CONFLICT(id) DO UPDATE SET state = excluded.state, cleared = 0',
        );

        this.selectShellSql = this.db.prepare('SELECT state, cleared FROM shells WHERE id = ?');
        this.updateShellSql = this.db.prepare('UPDATE shells SET cleared = ?, state = ? WHERE id = ?');

        this.insertConceptDescriptionSql = this.db.prepare('INSERT INTO conceptDescriptions (id) VALUES (?)');
        this.selectConceptDescriptionSql = this.db.prepare('SELECT id FROM conceptDescriptions WHERE id = ?');
    }

    public clear(): void {
        this.db.exec('BEGIN');
        try {
            this.deleteShellsSql.run();
            this.deleteSubmodelsSql.run();
            this.deleteConceptDescriptionsSql.run();
            this.db.exec('COMMIT');
        } catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
    }

    public close(): void {
        if (this.db.isOpen) {
            this.db.close();
        }
    }

    public registerSubmodels(submodels: Record<string, string | null>, shellId: string): void {
        this.db.exec('BEGIN');
        try {
            for (const id in submodels) {
                const result = this.selectSubmodelSql.get(id);
                const version = submodels[id];
                if (result) {
                    const shellIds: string[] = result.shellIds ? JSON.parse(String(result.shellIds)) : [];
                    if (!shellIds.includes(shellId)) {
                        this.updateSubmodelSql.run(JSON.stringify([...shellIds, shellId]), id);
                    }
                } else {
                    this.insertSubmodelSql.run(id, JSON.stringify([shellId]), version);
                }
            }

            this.db.exec('COMMIT');
        } catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
    }

    public registerConceptDescription(conceptDescription: aas.ConceptDescription): void {
        this.insertConceptDescriptionSql.run(conceptDescription.id);
    }

    public registerShell(shellId: string, state: ShellState): void {
        this.insertShellSql.run(shellId, state);
    }

    public hasShell(shellId: string): boolean {
        return this.selectShellSql.get(shellId) !== undefined;
    }

    public getShell(shellId: string): { state: ShellState; cleared: boolean } | undefined {
        const value = this.selectShellSql.get(shellId);
        if (!value) {
            return undefined;
        }

        return { state: Number(value.state) as ShellState, cleared: Number(value.cleared) !== 0 };
    }

    public setShellIndexCleared(shellId: string): void {
        this.updateShellSql.run(1, UNCHANGED, shellId);
    }

    public isShellIndexCleared(shellId: string): boolean {
        return this.getShell(shellId)?.cleared ?? false;
    }

    public getSubmodel(submodelId: string): { shellIds: string[]; version: string | null } | undefined {
        const result = this.selectSubmodelSql.get(submodelId);
        if (!result) {
            return undefined;
        }

        return {
            shellIds: JSON.parse(String(result.shellIds)),
            version: result.version ? String(result.version) : null,
        };
    }

    public hasConceptDescription(conceptDescriptionId: string): boolean {
        return this.selectConceptDescriptionSql.get(conceptDescriptionId) !== undefined;
    }
}
