// ==============================================
// Copyright (c) 2025 reall3d.com, MIT license
// ==============================================
import { Events } from '../../events/Events';
import { ModelStatus, SplatModel } from '../ModelData';
import { WorkerDispose, SplatDataFetcher, SplatUpdateShPalettesTexture, SplatUpdateShDegree, GetLodModelShDegree } from '../../events/EventConstants';
import {
    WkFetcherDataShDegree,
    WkA90FetcherDone,
    WkFetcherDownloadSplatCount,
    WkFetcherPalettes,
    WkFetcherSplatData,
    WkFetcherStatus,
    WkA02FetcherUrl,
    WkA02Dispose,
    WkXyz,
    WkUrl,
} from './WkConstants';

export function setupWorkerFetch(events: Events) {
    let disposed = false;
    const on = (key: number, fn?: Function, multiFn?: boolean): Function | Function[] => events.on(key, fn, multiFn);
    const fire = (key: number, ...args: any): any => events.fire(key, ...args);

    const mapUrlFn = new Map<string, Function>();
    const mapUrlModel = new Map<string, SplatModel>();

    let palettesUpdated = false;
    let lodModelShDegree = 0;

    const worker = new Worker(new URL('./WorkerFetch.ts', import.meta.url), { type: 'module' });

    on(SplatDataFetcher, (warpModel: SplatModel): Promise<any> => {
        if (disposed) {
            warpModel.status = ModelStatus.FetchFailed;
            return;
        }

        return new Promise<void>(fnResolve => {
            mapUrlModel.set(warpModel.opts.url, warpModel);
            mapUrlFn.set(warpModel.opts.url, fnResolve);
            try {
                worker.postMessage({ [WkA02FetcherUrl]: true, [WkUrl]: warpModel.opts.url });
            } catch (e) {
                // Worker 可能已终止，立即失败并清理，避免调用方永久等待
                mapUrlFn.delete(warpModel.opts.url);
                mapUrlModel.delete(warpModel.opts.url);
                warpModel.status = ModelStatus.FetchFailed;
                fnResolve();
            }
        });
    });

    on(GetLodModelShDegree, (): number => lodModelShDegree);

    on(
        WorkerDispose,
        () => {
            disposed = true;
            // 终止前先通知 Worker 取消进行中的下载
            try {
                worker.postMessage({ [WkA02Dispose]: true });
            } catch (e) {
                // 忽略已终止场景
            }
            worker.terminate();
            // 释放所有等待中的请求，避免调用方 Promise 永久挂起或继续写回已释放数据
            for (const model of mapUrlModel.values()) {
                model.status = ModelStatus.FetchAborted;
            }
            for (const fnResolve of mapUrlFn.values()) {
                fnResolve();
            }
            mapUrlFn.clear();
            mapUrlModel.clear();
        },
        true,
    );

    worker.onmessage = (e: any) => {
        const data: any = e.data;
        if (!data[WkA90FetcherDone] || disposed) return;

        const url: string = data[WkUrl];
        const fnResolve = mapUrlFn.get(url);
        const warpModel = mapUrlModel.get(url);
        const status = data[WkFetcherStatus];
        if (status == ModelStatus.FetchDone) {
            warpModel.status = ModelStatus.FetchDone;
            warpModel.splatData = data[WkFetcherSplatData];
            warpModel.xyz = data[WkXyz];
            warpModel.downloadSplatCount = data[WkFetcherDownloadSplatCount];
            warpModel.dataShDegree = data[WkFetcherDataShDegree];
            warpModel.palettes = data[WkFetcherPalettes];

            if (warpModel.palettes && !palettesUpdated) {
                lodModelShDegree = Math.max(lodModelShDegree, warpModel.dataShDegree);
                fire(SplatUpdateShPalettesTexture, warpModel.palettes);
                fire(SplatUpdateShDegree, warpModel.dataShDegree);
                palettesUpdated = true;
            }
        } else {
            warpModel.status = ModelStatus.FetchFailed;
        }

        mapUrlFn.delete(url);
        mapUrlModel.delete(url);
        fnResolve();
    };
}
