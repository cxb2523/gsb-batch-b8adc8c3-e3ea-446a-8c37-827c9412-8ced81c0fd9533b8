import React from 'react';

import Hammer from 'react-hammerjs';
import { clamp, round } from 'lodash';

require('./knob.sass')

const rotationFor = (value, min, max) => {
  const span = max - min;
  if (!span) return 0;
  const percentage = ((value - min) / span) * 100;
  return clamp(percentage, 0, 100) * 3.6;
};

const precisionFromStep = step => {
  const decimals = (step + '').split('.')[1];
  return decimals ? decimals.length : 0;
};

const toFiniteNumber = value => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : NaN;
};

export default class Knob extends React.Component {

  constructor(props){
    super(props)

    this.precision = precisionFromStep(props.step)
    this.dragging = false
    this.inputFocused = false
    this.startingVal = this.clampValue(this.initialValue())

    const initialVal = this.roundValue(this.startingVal)
    this.state = {
      val: initialVal,
      currentPercentage: clamp(((initialVal - props.min) / ((props.max - props.min) || 1)) * 100, 0, 100),
      precision: this.precision
    }
  }

  initialValue() {
    const fromValue = toFiniteNumber(this.props.value)
    if (!Number.isNaN(fromValue)) return fromValue
    const fromInit = toFiniteNumber(this.props.initVal)
    if (!Number.isNaN(fromInit)) return fromInit
    const fromMin = toFiniteNumber(this.props.min)
    return Number.isNaN(fromMin) ? 0 : fromMin
  }

  clampValue(value) {
    const numeric = toFiniteNumber(value)
    const safe = Number.isNaN(numeric) ? (toFiniteNumber(this.props.min) || 0) : numeric
    const min = toFiniteNumber(this.props.min)
    const max = toFiniteNumber(this.props.max)
    return clamp(safe, Number.isNaN(min) ? 0 : min, Number.isNaN(max) ? 1 : max)
  }

  roundValue(value) {
    return round(this.clampValue(value), this.precision)
  }

  componentDidMount () {
    this.updateCurrentPercentage()
  }

  // Sync with values coming from the engine / a fresh evaluation, but never
  // fight the user while a drag or text edit is in progress.
  componentDidUpdate(prevProps) {
    if (this.dragging || this.inputFocused) return
    if (prevProps.value === this.props.value) return

    const next = this.roundValue(this.props.value)
    if (next !== this.state.val) {
      this.setState({
        val: next,
        currentPercentage: clamp(((next - this.props.min) / ((this.props.max - this.props.min) || 1)) * 100, 0, 100)
      })
    }
    if (this.refs.input && typeof document !== 'undefined' && document.activeElement !== this.refs.input) {
      this.refs.input.value = round(next, this.precision)
    }
  }

  componentWillUnmount () {
    this.dragging = false
  }

  //
  // UX : touch / mouse management
  //

  handlePan = e => {
    if (!e) return
    if (e.preventDefault) e.preventDefault()

    // Same mapping as the original knob: vertical drag delta drives the value
    // from the drag-start value, scaled by the configured max.
    const variator = (this.props.max / 200) * e.deltaY
    const next = this.roundValue(this.startingVal + variator)

    this.setState({
      val: next,
      currentPercentage: clamp(((next - this.props.min) / ((this.props.max - this.props.min) || 1)) * 100, 0, 100)
    })

    if (this.refs.input) this.refs.input.value = round(next, this.precision)

    this.emitChange(next)
  }

  handlePanStart = e => {
    if (e && e.preventDefault) e.preventDefault()
    this.dragging = true
    this.startingVal = this.state.val
  }

  handlePanEnd = () => {
    this.dragging = false
  }

  handleInputFocus = () => {
    this.inputFocused = true
  }

  handleInputBlur = e => {
    this.inputFocused = false
    const parsed = toFiniteNumber(e.target.value)
    if (Number.isNaN(parsed)) {
      e.target.value = round(this.state.val, this.precision)
      return
    }
    const next = this.roundValue(parsed)
    this.setState({
      val: next,
      currentPercentage: clamp(((next - this.props.min) / ((this.props.max - this.props.min) || 1)) * 100, 0, 100)
    })
    e.target.value = round(next, this.precision)
    this.emitChange(next)
  }

  modifyValueByInput = e => {
    const parsed = toFiniteNumber(e.target.value)
    if (Number.isNaN(parsed)) return
    const next = this.roundValue(parsed)

    this.setState({
      val: next,
      currentPercentage: clamp(((next - this.props.min) / ((this.props.max - this.props.min) || 1)) * 100, 0, 100)
    })

    this.emitChange(next)
  }

  // UI

  updateCurrentPercentage = () => {
    let aPercent = ( this.props.max - this.props.min ) / 100
    let currentRelativePosition = this.state.val - this.props.min
    let currentPercentage = currentRelativePosition / aPercent

    this.setState({currentPercentage: currentPercentage})
  }

  //
  // DATA FLOW
  //

  emitChange = value => {
    const rounded = round(value, this.precision)
    if (typeof this.props.onValueChange === 'function') {
      this.props.onValueChange(rounded)
    }
  }

	render() {
    const displayValue = round(this.state.val, this.precision)
		return (
      <div className="component-knob" data-param={this.props.name}>
        <Hammer
          onPan={this.handlePan}
          onPanStart={this.handlePanStart}
          onPanEnd={this.handlePanEnd}
          direction="DIRECTION_VERTICAL"
          options={this.state.hammerOptions}>
          <div>
            <div className="name"> {this.props.name} </div>
            <div className="knob" style={{transform: `rotate(${(this.state.currentPercentage * 3.60)}deg)`}}>
            </div>
            <input
              className="number"
              type="number"
              min={this.props.min}
              max={this.props.max}
              step={this.props.step}
              ref="input"
              defaultValue={displayValue}
              onFocus={this.handleInputFocus}
              onBlur={this.handleInputBlur}
              onChange={this.modifyValueByInput} />
          </div>
        </Hammer>
      </div>
    )
  }
}
