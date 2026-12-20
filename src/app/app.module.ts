import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { HTTP_INTERCEPTORS, HttpClientModule } from '@angular/common/http';
import { ServiceWorkerModule } from '@angular/service-worker';
import { IonicModule } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { add, close, contractOutline, expandOutline, homeOutline, layersOutline, locateOutline, mapOutline,
  menuOutline, personCircleOutline, remove, searchOutline, compassOutline } from 'ionicons/icons';
import { environment } from '../environments/environment';
import { AppComponent } from './app.component';
import { AtlasMapComponent } from './map/atlas-map.component';
import { TranslatePipe } from './core/i18n/translate.pipe';
import { AuthInterceptor } from './core/http/auth.interceptor';

@NgModule({
  declarations: [AppComponent, AtlasMapComponent, TranslatePipe],
  imports: [BrowserModule, FormsModule, HttpClientModule, IonicModule.forRoot({ mode: 'ios' }),
    ServiceWorkerModule.register('ngsw-worker.js', {
      enabled: environment.production, registrationStrategy: 'registerWhenStable:30000'
    })],
  providers: [{ provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true }],
  bootstrap: [AppComponent]
})
export class AppModule {
  constructor() {
    addIcons({ add, close, contractOutline, expandOutline, homeOutline, layersOutline, locateOutline, mapOutline,
      menuOutline, personCircleOutline, remove, searchOutline, compassOutline });
  }
}
