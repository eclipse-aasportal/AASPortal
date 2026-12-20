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
import path from 'path';
import os from 'os';
import express, { Request, Response, json, urlencoded } from 'express';
import cors from 'cors';
import multer from 'multer';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { LOGGER, requestLogger } from 'aas-package';

import { Variable } from './variable.js';
import { RegisterRoutes } from './routes/routes.js';
import { Database } from './db/database.js';
import { EventService } from './event-service.js';
import { errorHandler } from './error-handler.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

@singleton()
export class Server {
    private readonly variable = container.resolve(Variable);
    private readonly logger = container.resolve(LOGGER);
    private readonly server: http.Server | https.Server;
    private readonly eventService = container.resolve(EventService);
    private readonly database = container.resolve(Database);
    private readonly app = express();
    private shuttingDown = false;
    private swaggerHtml?: string;

    public constructor() {
        this.setup();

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

        this.server.on('request', this.app);
        this.server.listen(this.variable.AAS_SERVER_PORT, () => {
            this.logger.info(`AAS-Server listening on ${this.variable.AAS_SERVER_PORT}`);
        });
    }

    private setup(): void {
        process.on('SIGTERM', this.shutdown);
        process.on('SIGINT', this.shutdown);
        process.on('uncaughtException', (error: Error) => {
            this.logger.error(`Uncaught exception: ${error?.message} Stack: ${error?.stack}`);
        });

        process.on('unhandledRejection', (reason, promise) => {
            this.logger.error(`Unhandled rejection at: ${promise}, reason: ${reason}`);
        });

        this.app.use(
            cors({
                origin: this.variable.CORS_ORIGIN,
                credentials: true,
            }),
        );

        this.app.use(compression());
        this.app.use(cookieParser());
        this.app.use(json());
        this.app.use(urlencoded({ extended: true }));
        this.app.use(requestLogger(this.logger));
        this.app.use(['/docs', '/swagger'], swaggerUi.serve, async (req: express.Request, res: express.Response) => {
            res.send(await this.getSwaggerHtml());
        });

        this.app.use('/health-check', (req, res) => {
            if (this.shuttingDown === false) {
                res.send('OK');
            } else {
                res.status(503).send('Server shutting down');
            }
        });

        this.app.get('/api/events', (req, res) => {
            res.setHeader('Content-Type', 'text/event-stream');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');
            res.flushHeaders();

            this.eventService.registerClient(res);
            this.eventService.emit(res, {
                packages: this.database.packageIndex.size,
                shells: this.database.shells.size,
                submodels: this.database.submodels.size,
                conceptDescriptions: this.database.conceptDescriptions.size,
            });

            req.on('close', () => {
                this.eventService.unregisterClient(res);
            });
        });

        RegisterRoutes(this.app, { multer: multer({ dest: os.tmpdir() }) });

        if (this.variable.ENABLE_STATIC_FILES) {
            this.app.use(express.static(this.variable.WEB_ROOT));
        }

        this.app.use(errorHandler);
        this.app.use(this.notFoundHandler);
    }

    private async getSwaggerHtml(): Promise<string> {
        if (this.swaggerHtml === undefined) {
            this.swaggerHtml = swaggerUi.generateHTML(
                JSON.parse((await fs.promises.readFile(path.join(this.variable.ASSETS, 'swagger.json'))).toString()),
            );
        }

        return this.swaggerHtml;
    }

    private notFoundHandler = (_req: Request, res: Response): void => {
        res.status(404).send({
            message: 'Not Found',
        });
    };

    private readonly shutdown = async (): Promise<void> => {
        if (this.shuttingDown) {
            return;
        }

        this.shuttingDown = true;
        const forceExit = setTimeout(() => {
            console.error('[shutdown] timeout – forcing exit');
            process.exit(1);
        }, SHUTDOWN_TIMEOUT_MS);

        forceExit.unref();
        const httpClosed = new Promise<void>((resolve, reject) => {
            this.server.close(err => (err ? reject(err) : resolve()));
        });

        this.server.closeIdleConnections?.();

        try {
            await httpClosed;
        } catch (err) {
            console.error('[shutdown] server.close error', err);
        }

        clearTimeout(forceExit);
        process.exit(0);
    };
}
