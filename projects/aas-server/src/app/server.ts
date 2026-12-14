/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container, singleton } from 'tsyringe';
import http from 'http';
import https from 'https';
import fs from 'fs';
import { LOGGER } from 'aas-package';

import { App } from './app.js';
import { Variable } from './variable.js';

@singleton()
export class Server {
    private readonly app = container.resolve(App);
    private readonly variable = container.resolve(Variable);
    private readonly logger = container.resolve(LOGGER);
    private readonly server: http.Server | https.Server;

    public constructor() {
        if (this.variable.HTTPS_KEY_FILE && this.variable.HTTPS_CERT_FILE) {
            this.server = https.createServer({
                key: fs.readFileSync(this.variable.HTTPS_KEY_FILE),
                cert: fs.readFileSync(this.variable.HTTPS_CERT_FILE),
            });
        } else if (this.variable.HTTPS_PFX_FILE) {
            this.server = https.createServer({
                pfx: fs.readFileSync(this.variable.HTTPS_PFX_FILE),
                passphrase: this.variable.AAS_SERVER_PASSWORD,
            });
        } else {
            this.server = http.createServer();
        }

        this.server.on('request', this.app.app);

        process.on('SIGTERM', this.shutdownHandler);
        process.on('SIGINT', this.shutdownHandler);

        this.server.listen(this.variable.AAS_SERVER_PORT, () => {
            this.logger.info(`AAS-Server listening on ${this.variable.AAS_SERVER_PORT}`);
        });
    }

    private readonly shutdownHandler = (signal: unknown): void => {
        this.logger.info(`Caught ${signal}, gracefully shutting down`);
        this.app.online = false;
        container.dispose();

        setTimeout(() => {
            this.logger.info('Shutting down application');
            this.server.close(() => {
                this.logger.info('All requests stopped, shutting down');
                process.exit();
            });
        }, 0);
    };
}
