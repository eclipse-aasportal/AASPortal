/******************************************************************************
 *
 * Copyright (c) 2019-2026 Fraunhofer IOSB-INA Lemgo,
 * eine rechtlich nicht selbstaendige Einrichtung der Fraunhofer-Gesellschaft
 * zur Foerderung der angewandten Forschung e.V.
 *
 *****************************************************************************/

import { container, singleton, Disposable } from 'tsyringe';
import { WebSocket, WebSocketServer } from 'ws';
import http from 'http';
import https from 'https';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import express, { Request, Response, json, text, urlencoded } from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import compression from 'compression';
import multer from 'multer';
import cookieParser from 'cookie-parser';
import session from 'express-session';

import { LOGGER, requestLogger } from 'aas-package';

import { Variable } from './variable.js';
import { WsService } from './ws-service.js';
import { IDENTITY_PROVIDER } from './auth/identity-provider-client.js';
import { SESSION_STORE } from './session/session-store.js';
import { checkIsDefined } from './utilities.js';
import { RegisterRoutes } from './routes/routes.js';
import { errorHandler } from './error-handler.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;
const WS_GRACE_MS = 5_000;

@singleton()
export class Server implements Disposable {
    private readonly variable = container.resolve(Variable);
    private readonly logger = container.resolve(LOGGER);
    private readonly wsService = container.resolve(WsService);
    private readonly identityProvider = container.resolve(IDENTITY_PROVIDER);
    private readonly sessionStore = container.resolve(SESSION_STORE);
    private readonly app = express();
    private readonly wss: WebSocketServer;
    private readonly server: http.Server | https.Server;
    private swaggerHtml?: string;
    private shuttingDown = false;

    private readonly sessionParser = session({
        saveUninitialized: false,
        secret: checkIsDefined(this.variable.SESSION_SECRET, 'SESSION_SECRET'),
        resave: false,
        store: this.sessionStore,
        cookie: {
            secure: 'auto',
            httpOnly: true,
            sameSite: 'lax',
            maxAge: this.variable.SESSION_TTL * 1000,
        },
    });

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
                passphrase: this.variable.HTTPS_PFX_PASSWORD,
            });
        } else {
            this.server = http.createServer();
        }

        this.wss = new WebSocketServer({ clientTracking: false, noServer: true });
        this.wss.on('connection', this.onConnection);
        this.wss.on('close', this.onClose);
        this.wss.on('error', this.onError);

        this.server.on('request', this.app);
        this.server.on('upgrade', (request, socket, head) => {
            this.sessionParser(request as express.Request, {} as express.Response, () => {
                this.wss.handleUpgrade(request, socket, head, ws => {
                    this.wss.emit('connection', ws, request);
                });
            });
        });

        this.server.listen(this.variable.AAS_NODE_PORT, () => {
            const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'package.json');
            let version = 'N/A';
            fs.promises
                .readFile(file, 'utf-8')
                .then(data => {
                    const packageJson = JSON.parse(data);
                    version = packageJson.version ?? version;
                })
                .catch(error => {
                    this.logger.error(`Failed to read package.json: ${error?.message}`);
                })
                .finally(() => {
                    this.logger.info(`AASNode v${version} listening on ${this.variable.AAS_NODE_PORT}`);
                });
        });
    }

    public dispose(): Promise<void> {
        return this.shutdown();
    }

    private onConnection = (ws: WebSocket, req: express.Request): void => {
        const endpoints = req.session.endpoints ?? [];
        this.wsService.registerClient(ws, endpoints);
    };

    private onClose = (): void => {
        this.wss.off('connection', this.onConnection);
        this.wss.off('close', this.onClose);
        this.wss.off('error', this.onError);
    };

    private onError = (error: Error): void => {
        this.logger.error(`WebSocket server error: ${error?.message}`);
    };

    private setup(): void {
        process.on('SIGTERM', this.shutdown);
        process.on('SIGINT', this.shutdown);
        process.on('uncaughtException', (error: Error) => {
            this.logger.error(`Uncaught exception: ${error?.message} Stack: ${error?.stack}`);
        });

        process.on('unhandledRejection', (reason, promise) => {
            this.logger.error(`Unhandled Rejection at: ${promise}, reason: ${reason}`);
        });

        this.app.set('trust proxy', true);
        this.app.use(
            cors({
                origin: this.variable.CORS_ORIGIN,
                allowedHeaders: ['Origin', 'Content-Type'],
                credentials: true,
                maxAge: 86400,
            }),
        );

        this.app.use(cookieParser());
        this.app.use(this.sessionParser);
        this.app.use(this.identityProvider.middleware());
        this.app.use(compression());
        this.app.use(json());
        this.app.use(text());
        this.app.use(urlencoded({ extended: true }));
        this.app.use(requestLogger(this.logger));
        this.app.use(
            ['/api/swagger', '/api/docs'],
            swaggerUi.serve,
            async (_req: express.Request, res: express.Response) => {
                res.send(await this.getSwaggerHtml());
            },
        );

        this.app.get('/auth/me', async (req, res) => {
            await this.identityProvider.me(req, res);
        });

        this.app.get('/auth/login', async (req, res) => {
            await this.identityProvider.login(req, res);
        });

        this.app.use('/auth/callback', async (req, res) => {
            await this.identityProvider.callback(req, res);
        });

        this.app.post('/auth/logout', async (req, res) => {
            await this.identityProvider.logout(req, res);
        });

        this.app.post('/auth/accounts', async (req, res) => {
            await this.identityProvider.createAccount(req, res);
        });

        this.app.patch('/auth/accounts', async (req, res) => {
            await this.identityProvider.updateAccount(req, res);
        });

        this.app.delete('/auth/accounts', async (req, res) => {
            await this.identityProvider.deleteAccount(req, res);
        });

        RegisterRoutes(this.app, { multer: multer({ dest: os.tmpdir() }) });

        this.app.use(express.static(this.variable.WEB_ROOT));
        this.app.use((req: Request, res: Response) => {
            if (req.method === 'GET' && req.accepts('html')) {
                const file = path.join(this.variable.WEB_ROOT, 'index.html');
                if (fs.existsSync(file)) {
                    return res.sendFile(file);
                }
            }

            return res.status(404).send({ name: 'ApplicationError', message: 'Not Found' });
        });

        this.app.use(errorHandler);
    }

    private async getSwaggerHtml(): Promise<string> {
        if (this.swaggerHtml === undefined) {
            this.swaggerHtml = swaggerUi.generateHTML(
                JSON.parse((await fs.promises.readFile(path.join(this.variable.ASSETS, 'swagger.json'))).toString()),
            );
        }

        return this.swaggerHtml;
    }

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
        this.wss.close();
        for (const client of this.wss.clients) {
            if (client.readyState === WebSocket.OPEN) {
                client.close(1001, 'Server shutting down');
            }
        }

        const graceTimer = setTimeout(() => {
            for (const client of this.wss.clients) {
                client.terminate();
            }

            this.server.closeAllConnections?.();
        }, WS_GRACE_MS);

        graceTimer.unref();

        try {
            await httpClosed;
        } catch (err) {
            console.error('[shutdown] server.close error', err);
        }

        clearTimeout(graceTimer);
        clearTimeout(forceExit);
        process.exit(0);
    };
}
