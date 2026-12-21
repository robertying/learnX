import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
} from '@fluentui/react-components';
import dayjs from 'dayjs';
import Spacing from 'constants/Spacing';
import type { DateRangePickerProps } from './DateRangePicker.shared';

export type { DateRangePickerProps } from './DateRangePicker.shared';

/** A date as an `<input type="date">` value, in local time. */
const toInputValue = (date: Date) => dayjs(date).format('YYYY-MM-DD');

/**
 * An `<input type="date">` value as a local date, or nothing while the field
 * is cleared or half typed. The year is set as written: `Date` reads one
 * below 100 as 19xx, and typing 2027 passes through the years 2, 20 and 202.
 */
const parseInput = (value: string) => {
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return undefined;
  }
  const date = new Date(2000, 0, 1);
  date.setFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date;
};

/**
 * Picks a date range in a Fluent dialog: two date boxes (the system's date
 * picker drops from each), with Save as its primary button.
 */
const DateRangePicker: React.FC<DateRangePickerProps> = props => (
  <Dialog
    open={props.visible}
    onOpenChange={(_event, data) => {
      if (!data.open) {
        props.onDismiss();
      }
    }}
  >
    {/* Mounted per opening (the dialog's surface is), so each one starts
        from the props. */}
    <DateRangeSurface {...props} />
  </Dialog>
);

const DateRangeSurface: React.FC<DateRangePickerProps> = ({
  title,
  startLabel,
  endLabel,
  saveLabel,
  cancelLabel,
  startDate: initialStartDate,
  endDate: initialEndDate,
  onConfirm,
  onDismiss,
}) => {
  // Each box's own text, kept as typed: a date typed digit by digit passes
  // through others (a year of 2, a month of 1 on the way to 12), and a box
  // set back to the last date that fit would lose the digits typed so far.
  const [start, setStart] = useState(() =>
    toInputValue(initialStartDate ?? new Date()),
  );
  const [end, setEnd] = useState(() =>
    initialEndDate ? toInputValue(initialEndDate) : start,
  );
  const startDate = parseInput(start);
  const endDate = parseInput(end);
  const endFits = !!startDate && !!endDate && endDate >= startDate;

  const handleStartChange = (value: string) => {
    setStart(value);
    const date = parseInput(value);
    if (date && endDate && endDate < date) {
      setEnd(value);
    }
  };

  return (
    <DialogSurface>
      <DialogBody>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <View style={styles.fields}>
            <Field
              label={startLabel}
              validationState={startDate ? 'none' : 'error'}
            >
              <Input
                type="date"
                value={start}
                onChange={(_event, data) => handleStartChange(data.value)}
              />
            </Field>
            <Field
              label={endLabel}
              validationState={!startDate || endFits ? 'none' : 'error'}
            >
              <Input
                type="date"
                value={end}
                min={startDate ? start : undefined}
                onChange={(_event, data) => setEnd(data.value)}
              />
            </Field>
          </View>
        </DialogContent>
        <DialogActions>
          <Button
            appearance="primary"
            // Until both boxes hold a date, the end on or after the start.
            disabled={!endFits}
            onClick={() => {
              if (startDate && endDate) {
                onConfirm({ startDate, endDate });
              }
            }}
          >
            {saveLabel}
          </Button>
          <Button appearance="secondary" onClick={onDismiss}>
            {cancelLabel}
          </Button>
        </DialogActions>
      </DialogBody>
    </DialogSurface>
  );
};

const styles = StyleSheet.create({
  fields: {
    gap: Spacing.m,
    paddingVertical: Spacing.s,
  },
});

export default DateRangePicker;
