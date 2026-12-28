import type {LaunchCommand} from './playback';

export type BrowserId='edge'|'chrome';

export interface BrowserAdapter {
  readonly id:BrowserId;
  readonly label:string;
  findExecutable():string|null;
  command(executable:string,url:string,profileDir:string):LaunchCommand;
}
