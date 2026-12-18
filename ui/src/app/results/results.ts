import { Component, OnDestroy, OnInit, inject, ChangeDetectionStrategy, effect } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Subscription } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ResultsService } from './results.service';
import { IStandingRow } from './results.model';
import { DateService } from '../services/date.service';
import { SportService } from '../services/sport.service';
import { SPORT_OPTIONS } from '../enums/sports.enum';

@Component({
  selector: 'app-results',
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './results.html',
  styleUrl: './results.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class ResultsComponent implements OnInit, OnDestroy {
  standings: IStandingRow[] = [];
  /** Bound as string so native <select> options work reliably. */
  season = '';
  seasons: string[] = [];
  loading = true;
  error: string | null = null;

  printOpen = false;
  private standingsRequest?: Subscription;

  private readonly resultsService = inject(ResultsService);
  private readonly dateService = inject(DateService);
  private readonly sportService = inject(SportService);

  constructor() {
    effect(() => {
      this.sportService.sportKey();
      if (this.season) {
        this.loadStandings();
      }
    });
  }

  get sportLabel(): string {
    const key = this.sportService.sportKey();
    return SPORT_OPTIONS.find((option) => option.key === key)?.label ?? key;
  }

  get standingsTotals() {
    const totals = { wins: 0, losses: 0, voids: 0, superchargePoints: 0, points: 0 };

    for (const row of this.standings) {
      totals.wins += row.wins;
      totals.losses += row.losses;
      totals.voids += row.voids;
      totals.superchargePoints += row.superchargePoints;
      totals.points += row.points;
    }

    return totals;
  }

  get show2026PlayoffTiebreakers(): boolean {
    return this.season === '2026' && this.sportService.sportKey() === 'americanfootball_ncaaf';
  }

  ngOnInit(): void {
    const current = this.dateService.getSeasonYear();
    // Always offer current + prior seasons (includes LOTW 2025 import)
    const years = new Set<number>([current, current - 1, current - 2, 2025, 2024]);
    this.seasons = [...years].filter((y) => y >= 2024).sort((a, b) => b - a).map(String);
    // Prefer 2025 when present (imported LOTW season); else current
    this.season = this.seasons.includes('2025') ? '2025' : String(current);
    this.loadStandings();
  }

  onSeasonChange(season: string): void {
    this.season = season;
    this.loadStandings();
  }

  openPrint(): void {
    if (this.loading || this.error || !this.standings.length) return;
    this.printOpen = true;
    document.body.classList.add('summary-print-open');
  }

  closePrint(): void {
    this.printOpen = false;
    document.body.classList.remove('summary-print-open');
  }

  printSheet(): void {
    window.print();
  }

  ngOnDestroy(): void {
    this.standingsRequest?.unsubscribe();
    this.closePrint();
  }

  private loadStandings(): void {
    this.standingsRequest?.unsubscribe();
    this.loading = true;
    this.error = null;
    const seasonNum = Number(this.season);
    this.standingsRequest = this.resultsService
      .getStandings(seasonNum, this.sportService.sportKey())
      .subscribe({
      next: (res) => {
        this.standings = res.standings ?? [];
        this.loading = false;
      },
      error: (err: HttpErrorResponse) => {
        if (err.status === 401) {
          this.error = 'Session expired. Log out and log in again.';
        } else if (err.status === 503) {
          this.error =
            'API is still connecting to MongoDB. Wait a few seconds and refresh.';
        } else {
          this.error =
            err.error?.message || 'Could not load standings.';
        }
        this.loading = false;
      },
    });
  }
}
