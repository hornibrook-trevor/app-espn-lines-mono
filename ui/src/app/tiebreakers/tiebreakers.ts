import { Component, inject, OnInit, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../services/auth.service';
import { environment } from '../../environments/environment';

interface PlayoffOption {
  id: string;
  eventId: string;
  matchup: string;
  market: 'spreads' | 'totals';
  team: string;
  line: number;
}

interface PlayoffView {
  eligible: boolean;
  season?: number;
  place?: number;
  round?: string | null;
  message?: string;
  options?: PlayoffOption[];
  history?: Array<Pick<PlayoffOption, 'team' | 'line' | 'market'> & {
    round: string;
    status: 'pending' | 'won' | 'lost' | 'void';
  }>;
}

@Component({
  selector: 'app-tiebreakers',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './tiebreakers.html',
})
export class TiebreakersComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly url = environment.apiBaseUrl + '/tiebreakers';

  readonly view = signal<PlayoffView | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  selection = '';

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.busy.set(true);
    this.error.set('');
    this.http.get<PlayoffView>(this.url, { headers: this.auth.authHeaders() }).subscribe({
      next: (data) => {
        this.view.set(data);
        this.selection = '';
        this.busy.set(false);
      },
      error: () => {
        this.busy.set(false);
        this.error.set('Could not load tiebreakers.');
      },
    });
  }

  save(): void {
    const choice = this.view()?.options?.find((option) => option.id === this.selection);
    if (!choice || this.busy()) return;
    const { eventId, team, line, market } = choice;
    this.error.set('');
    this.busy.set(true);
    this.http.post(this.url, { eventId, team, line, market }, { headers: this.auth.authHeaders() })
      .subscribe({
        next: () => this.load(),
        error: (response) => {
          this.busy.set(false);
          this.error.set(typeof response.error?.message === 'string'
            ? response.error.message : 'Could not save your pick.');
        },
      });
  }

  formatPick(pick: Pick<PlayoffOption, 'market' | 'team' | 'line'>): string {
    const sign = pick.market === 'spreads' && pick.line > 0 ? '+' : '';
    return pick.team + ' ' + sign + pick.line;
  }
}
