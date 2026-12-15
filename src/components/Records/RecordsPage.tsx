import React, { useState } from 'react';
import type { Record, BabyInfo } from '../../types';
import { VaccinePage } from '../Vaccine/VaccinePage';
import { FormulaPage } from '../Formula/FormulaPage';
import { SolidFoodStatsPage } from '../SolidFood/SolidFoodStatsPage';

interface RecordsPageProps {
  records: Record[];
  babyInfo: BabyInfo;
  isConnected: boolean;
  onUpdateIngredients: (label: string, newIngredients: string[]) => Promise<boolean>;
  onRenameFood: (oldLabel: string, newLabel: string) => Promise<boolean>;
  onAddVaccine: (data: Omit<Record, 'id' | 'time' | 'updatedAt'>[]) => Promise<boolean>;
  onMarkVaccineDone: (record: Record, actualDate: number) => Promise<boolean>;
  onEditVaccine: (record: Record, newEndTimestamp: number, newNote: string, newSubType: string, newLabel: string, newAmount?: number) => Promise<boolean>;
  onEditPendingVaccine: (record: Record, newTimestamp: number, newNote: string, newSubType: string, newLabel: string) => Promise<boolean>;
  onDeleteVaccine: (id: string) => void;
  onFormulaAdd: (data: Omit<Record, 'id' | 'time' | 'updatedAt'>) => Promise<boolean>;
  onFormulaUpdate: (record: Record) => Promise<boolean>;
  onFormulaDelete: (id: string) => void;
}

type SubTab = 'babyfood' | 'vaccine' | 'formula';

export const RecordsPage: React.FC<RecordsPageProps> = ({
  records, babyInfo,
  isConnected,
  onUpdateIngredients,
  onRenameFood,
  onAddVaccine, onMarkVaccineDone, onEditVaccine, onEditPendingVaccine, onDeleteVaccine,
  onFormulaAdd, onFormulaUpdate, onFormulaDelete,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('babyfood');

  return (
    <div className="space-y-5">
      <h2 className="sr-only">管理</h2>
      <div className="flex bg-slate-100 dark:bg-slate-800 rounded-2xl p-1">
        {([
          { id: 'babyfood', label: '🥣 副食品' },
          { id: 'formula', label: '🍼 奶粉' },
          { id: 'vaccine', label: '💉 疫苗' },
        ] as { id: SubTab; label: string }[]).map(tab => (
          <button
            key={tab.id}
            onClick={() => setSubTab(tab.id)}
            className={`flex-1 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
              subTab === tab.id
                ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100 shadow-sm'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'babyfood' && (
        <SolidFoodStatsPage records={records} onUpdateIngredients={onUpdateIngredients} isConnected={isConnected} onRenameFood={onRenameFood} />
      )}

      {subTab === 'vaccine' && (
        <VaccinePage
          records={records}
          babyInfo={babyInfo}
          onAddVaccine={onAddVaccine}
          onMarkDone={onMarkVaccineDone}
          onEditVaccine={onEditVaccine}
          onEditPendingVaccine={onEditPendingVaccine}
          onDeleteVaccine={onDeleteVaccine}
        />
      )}

      {subTab === 'formula' && (
        <FormulaPage
          records={records}
          onAdd={onFormulaAdd}
          onUpdate={onFormulaUpdate}
          onDelete={onFormulaDelete}
        />
      )}
    </div>
  );
};
