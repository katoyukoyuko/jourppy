import * as React from "react"
import { format } from "date-fns"
import { ja, enUS, zhCN, zhTW, ko, es } from 'date-fns/locale'
import { Calendar as CalendarIcon, Clock } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Input } from "@/components/ui/input"

const localeMap = {
  ja: ja,
  en: enUS,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  ko: ko,
  es: es,
}

interface DateTimePickerProps {
  value?: Date
  onChange: (date: Date | undefined) => void
  placeholder?: string
  locale?: string
  disabled?: boolean
}

export function DateTimePicker({
  value,
  onChange,
  placeholder = "Pick a date and time",
  locale = "en",
  disabled = false,
}: DateTimePickerProps) {
  const [open, setOpen] = React.useState(false)
  const dateLocale = localeMap[locale as keyof typeof localeMap] || enUS
  const [time, setTime] = React.useState<string>(
    value && value instanceof Date && !isNaN(value.getTime()) ? format(value, "HH:mm") : "12:00"
  )

  // Sync time state when value changes
  React.useEffect(() => {
    if (value && value instanceof Date && !isNaN(value.getTime())) {
      setTime(format(value, "HH:mm"))
    }
  }, [value])

  const handleDateSelect = (date: Date | undefined) => {
    if (date) {
      const [hours, minutes] = time.split(':')
      date.setHours(parseInt(hours), parseInt(minutes))
      onChange(date)
    } else {
      onChange(undefined)
    }
  }

  const handleTimeChange = (newTime: string) => {
    setTime(newTime)
    if (value && newTime && newTime.includes(':')) {
      const [hours, minutes] = newTime.split(':')
      const parsedHours = parseInt(hours)
      const parsedMinutes = parseInt(minutes)
      if (!isNaN(parsedHours) && !isNaN(parsedMinutes)) {
        const newDate = new Date(value)
        newDate.setHours(parsedHours, parsedMinutes)
        onChange(newDate)
      }
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={"outline"}
          className={cn(
            "w-full justify-start text-left font-normal",
            !value && "text-muted-foreground"
          )}
          disabled={disabled}
          data-testid="button-datetime-picker"
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          {value && !isNaN(value.getTime()) ? (
            format(value, "PPP p", { locale: dateLocale })
          ) : (
            <span>{placeholder}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={value}
          onSelect={handleDateSelect}
          locale={dateLocale}
          initialFocus
        />
        <div className="p-3 border-t border-border">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-muted-foreground" />
            <Input
              type="time"
              value={time}
              onChange={(e) => handleTimeChange(e.target.value)}
              className="w-full"
              data-testid="input-time"
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
