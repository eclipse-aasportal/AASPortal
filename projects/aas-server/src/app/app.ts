/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import path from 'path';
import fs from 'fs';
import os from 'os';
import multer from 'multer';
import { container, singleton } from 'tsyringe';
import express, { Express, Request, Response, json, urlencoded } from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import { LOGGER, requestLogger } from 'aas-package';

import { Variable } from './variable.js';
import { RegisterRoutes } from './routes/routes.js';
import { errorHandler } from './error-handler.js';
import { EventService } from './event-service.js';
import { Database } from './db/database.js';

const shutdownTime = 15000;

@singleton()
export class App {
    private readonly logger = container.resolve(LOGGER);
    private readonly variable: Variable = container.resolve(Variable);
    private readonly eventService = container.resolve(EventService);
    private readonly database = container.resolve(Database);
    private swaggerHtml?: string;

    public constructor() {
        this.app = express();
        this.setup();
    }

    public online = true;

    public readonly app: Express;

    private setup(): void {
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
            if (this.online) {
                res.send('OK');
            } else {
                res.status(503).send('Server shutting down');
            }
        });

        this.app.use('/long-response', (req, res) => {
            setTimeout(() => res.send('Finally! OK'), shutdownTime);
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
}
