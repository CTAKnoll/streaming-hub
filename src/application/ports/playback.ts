import type {Display,LaunchId,ProfileId,ServiceId,SetId,Result,LaunchStatus,State} from '../../domain/contracts';
export interface WindowCandidate {handle:string;pid:number;processStart:string;displayId:string|null}
export interface OwnedWindow {readonly candidate:WindowCandidate;readonly proof:string}
export interface LaunchCommand {executable:string;args:readonly string[]}
export interface SpawnContext {launchId:LaunchId;pid:number|null}
export interface WindowSupervisor {
 listCandidateWindows():Promise<readonly WindowCandidate[]>;
 spawnProvider(command:LaunchCommand,launchId:LaunchId):Promise<Result<SpawnContext>>;
 awaitOwnedWindow(context:SpawnContext,before:readonly WindowCandidate[],deadlineMs:number,signal:AbortSignal):Promise<Result<OwnedWindow>>;
 placeOwnedWindow(window:OwnedWindow,display:Display):Promise<Result<null>>;
 requestCloseOwnedWindow(window:OwnedWindow):Promise<Result<null>>;
 observeOwnedWindowClosed(window:OwnedWindow,deadlineMs:number,signal:AbortSignal):Promise<Result<null>>;
}
export interface LaunchIntent {workId:string;editionId:string|null;timelineId:string|null;positionMs:number|null}
export interface LaunchInput {serviceId:ServiceId;profileId:ProfileId|null;setId:SetId;command:LaunchCommand;display:Display|null;intent?:LaunchIntent}
export interface LaunchJournal {begin(id:LaunchId,input:LaunchInput,at:number):void;transition(id:LaunchId,state:Exclude<State,'idle'|'preparing'>,at:number,reason:string):void;recover(at:number):void}
export interface Dashboard {hide():void;restore():void;notify(status:LaunchStatus):void}
export interface LaunchCoordinator {start(input:LaunchInput):Promise<Result<LaunchStatus>>;return(id:LaunchId):Promise<Result<LaunchStatus>>;status():LaunchStatus;displayLost():void}
