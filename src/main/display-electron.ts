import {screen,type BrowserWindow} from 'electron';import type {Display} from '../domain/contracts';
export function displays():Display[]{const primary=screen.getPrimaryDisplay().id;return screen.getAllDisplays().map(d=>({id:String(d.id),label:d.label||'Display',x:d.bounds.x,y:d.bounds.y,width:d.bounds.width,height:d.bounds.height,primary:d.id===primary}));}
export function applyDisplay(win:BrowserWindow,selected:Display|null){
 win.setFullScreen(false);
 if(selected){win.setBounds({x:selected.x,y:selected.y,width:selected.width,height:selected.height});win.setFullScreen(true);}else{const p=screen.getPrimaryDisplay().workArea;win.setBounds({x:p.x+Math.floor(p.width*.1),y:p.y+Math.floor(p.height*.1),width:Math.round(p.width*.8),height:Math.round(p.height*.8)});}
}
